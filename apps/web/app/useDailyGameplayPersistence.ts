'use client';

import { useEffect, useRef, useState } from 'react';
import {
  type DailyPublicPuzzle,
  type DailyRulesetVersion,
} from '@initial-baseball/shared';
import { getDailyAtBatContributionRulesetVersion } from './dailyAtBatContributionActivation';
import { canCreateCompletedResultFromLoadedSave } from './dailyCompletedResultActivation';
import {
  createBrowserDailyAtBatGameplayLifecycle,
  type DailyAtBatContributionSession,
} from './dailyAtBatGameplayLifecycle';
import { persistGameplayThenFreezeDailyAtBats } from './dailyAtBatGameplayCommit';
import {
  createBrowserDailyAtBatResultClient,
  type DailyAtBatDeliveryState,
} from './dailyAtBatResultClient';
import { createBrowserDailyAtBatOwnershipCoordinator } from './dailyAtBatOwnershipCoordinator';
import {
  clearSavedDailyGame,
  hasPersistedDailyGameValue,
  loadSavedDailyGameWithProvenance,
  saveDailyGame,
  type LoadedSavedDailyGame,
  type SaveDailyGameInput,
} from './dailyLocalStorage';
import { scopedSignedGameStorage } from './signedGameLocalStorage';
import { getDailyModeStorage, isDailyModeSaveCompatible } from './dailyModeStorage';
import {
  createDailyGameplayPersistenceSession,
} from './dailyGameplayPersistenceSession';
import {
  getDailyGameplayPersistenceSessionKey,
  isDailyResultCollectionEnabled,
  type DailyGameplayAccess,
} from './dailyGameplayPersistenceAuthority';

export function useDailyGameplayPersistence({
  puzzle,
  rulesetVersion,
  initialProgressionToken,
  serverOwned = false,
  signedCompletion = false,
  signedSaveScope = '',
  requireFreshOwnerRestore = false,
  hasLoadedSavedState,
  saveInput,
  onRestore,
  onPersistenceSessionInvalidated,
  submitCompletedResultCreationIfEligible,
}: {
  puzzle: DailyPublicPuzzle;
  rulesetVersion: DailyRulesetVersion;
  initialProgressionToken: string;
  serverOwned?: boolean;
  signedCompletion?: boolean;
  signedSaveScope?: string;
  requireFreshOwnerRestore?: boolean;
  hasLoadedSavedState: boolean;
  saveInput: SaveDailyGameInput;
  onRestore: (loaded: LoadedSavedDailyGame | null, signal?: AbortSignal) => void | Promise<void>;
  onPersistenceSessionInvalidated: () => void;
  submitCompletedResultCreationIfEligible: (input: {
    allowCreate: boolean;
    creationSubmissionId?: string | null;
  }) => void;
}) {
  const sessionKey = getDailyGameplayPersistenceSessionKey(puzzle, rulesetVersion)
    + (signedCompletion ? ':' + signedSaveScope : '');
  const [access, setAccess] = useState<DailyGameplayAccess>('checking');
  const [readySessionKey, setReadySessionKey] = useState<string | null>(null);
  const [contribution, setContribution] = useState<DailyAtBatContributionSession | null>(null);
  const [comparisonExclusion, setComparisonExclusion] = useState<{
    sessionKey: string;
    resultId: string | null;
  } | null>(null);
  const restoreRef = useRef(onRestore);
  const persistenceSessionInvalidatedRef = useRef(onPersistenceSessionInvalidated);
  const completedResultRef = useRef(submitCompletedResultCreationIfEligible);
  const [persistenceSession] = useState(() => createDailyGameplayPersistenceSession({
    onAccessChange: setAccess,
    onContributionChange: setContribution,
    onReadySessionKeyChange: setReadySessionKey,
    onPersistenceSessionInvalidated: () => persistenceSessionInvalidatedRef.current(),
  }));
  restoreRef.current = onRestore;
  persistenceSessionInvalidatedRef.current = onPersistenceSessionInvalidated;
  completedResultRef.current = submitCompletedResultCreationIfEligible;

  useEffect(() => {
    if (serverOwned) return;
    let cancelled = false;
    const restoreAbort = new AbortController();
    const ownedSessionKey = sessionKey;
    persistenceSession.beginSession(ownedSessionKey);
    const storage = gameStorage();
    const initialLoaded = loadCompatible(puzzle, rulesetVersion, initialProgressionToken, storage);
    const contributionRulesetVersion = getDailyAtBatContributionRulesetVersion(
      rulesetVersion,
      initialLoaded,
    );

    if (contributionRulesetVersion === null) {
      if (requireFreshOwnerRestore) { persistenceSession.setAccess('blocked'); return () => { restoreAbort.abort(); persistenceSession.releaseSession(ownedSessionKey); }; }
      setComparisonExclusion({ sessionKey: ownedSessionKey, resultId: null });
      restoreCompatibility(initialLoaded);
      persistenceSession.markReady(ownedSessionKey);
      persistenceSession.setAccess('compatibility');
      return () => {
        cancelled = true; restoreAbort.abort();
        persistenceSession.releaseSession(ownedSessionKey);
      };
    }

    const identity = {
      id: puzzle.id,
      puzzleDate: puzzle.puzzleDate,
      puzzleNumber: puzzle.puzzleNumber,
      rulesetVersion: contributionRulesetVersion,
    } as const;
    const lifecycle = createBrowserDailyAtBatGameplayLifecycle(identity, storage);
    const resultClient = createBrowserDailyAtBatResultClient(storage);
    if (!signedCompletion) persistenceSession.configureOwnerRuntime({ identity, lifecycle, resultClient });

    const coordinator = createBrowserDailyAtBatOwnershipCoordinator({
      identity,
      ...(signedCompletion ? { saveScope: signedSaveScope } : {}),
      // Preserve the existing exclusive gameplay lock, without creating or
      // changing a legacy competitive journal for the signed cohort.
      journal: signedCompletion ? { read: () => ({ kind: 'missing' }), advanceGeneration: () => 'unavailable' } : lifecycle.journal,
      reloadDurableState: async ({ generation, contribution: ownerContribution }) => {
        const loaded = loadCompatible(puzzle, rulesetVersion, initialProgressionToken, storage);
        const next = !signedCompletion && ownerContribution === 'enabled'
          && isDailyResultCollectionEnabled(puzzle.id)
          ? lifecycle.prepareOwner({
              loaded,
              hadPersistedGameplayValue: hasPersistedDailyGameValue(puzzle.puzzleDate, storage),
              claimedGeneration: generation,
              totalAtBats: puzzle.pitches.length,
            })
          : signedCompletion ? null : lifecycle.prepareOwnerWithoutContribution({
              loaded,
              totalAtBats: puzzle.pitches.length,
            });
        if (cancelled || !persistenceSession.isActiveSession(ownedSessionKey)) return;
        if (next === null) persistenceSession.clearContribution();
        else persistenceSession.setContribution(next);
        if (signedCompletion) persistenceSession.setCompletionPolicy(false);
        setComparisonExclusion({
          sessionKey: ownedSessionKey,
          resultId: signedCompletion ? null : lifecycle.readDurableAttemptId(),
        });
        await restoreRef.current(loaded,restoreAbort.signal);
        if (!cancelled && persistenceSession.isActiveSession(ownedSessionKey)) persistenceSession.markReady(ownedSessionKey);
      },
    });
    const unsubscribe = coordinator.subscribe((state) => {
      if (cancelled) return;
      if (state.status === 'owner') {
        const ownerDelivery = !signedCompletion && state.contribution === 'enabled'
          && isDailyResultCollectionEnabled(puzzle.id)
          ? resultClient.createOwnerDeliverySession(identity)
          : null;
        persistenceSession.replaceDeliverySession(ownerDelivery);
        persistenceSession.setAccess('owner');
        const expected = persistenceSession.getContribution();
        if (state.contribution === 'enabled' && ownerDelivery === null) {
          if (expected?.status === 'active') persistenceSession.failCurrentContribution(expected);
          return;
        }
        if (ownerDelivery !== null) {
          void ownerDelivery.retryPending().then((results) => {
            if (!cancelled && results.some(isContributionDeliveryFailure)) {
              persistenceSession.failCurrentContribution(expected);
            }
          });
        }
      } else if (state.status === 'follower') {
        persistenceSession.replaceDeliverySession(null);
        persistenceSession.markNotReady(ownedSessionKey);
        persistenceSession.setAccess('follower');
        persistenceSession.setCompletionPolicy(false);
      } else if (state.status === 'blocked') {
        persistenceSession.replaceDeliverySession(null);
        persistenceSession.markNotReady(ownedSessionKey);
        persistenceSession.setAccess('blocked');
        persistenceSession.clearContribution();
        persistenceSession.setCompletionPolicy(false);
      } else {
        persistenceSession.replaceDeliverySession(null);
        persistenceSession.clearContribution();
        if (requireFreshOwnerRestore) {
          persistenceSession.markNotReady(ownedSessionKey);
          persistenceSession.setAccess('blocked'); return;
        }
        setComparisonExclusion({
          sessionKey: ownedSessionKey,
          resultId: signedCompletion ? null : lifecycle.readDurableAttemptId(),
        });
        restoreCompatibility(loadCompatible(
          puzzle,
          rulesetVersion,
          initialProgressionToken,
          storage,
        ));
        persistenceSession.markReady(ownedSessionKey);
        persistenceSession.setAccess('compatibility');
      }
    });
    persistenceSession.setAccess('follower');
    coordinator.start();

    return () => {
      cancelled = true; restoreAbort.abort();
      persistenceSession.releaseSession(ownedSessionKey);
      unsubscribe();
      coordinator.stop();
    };

    function restoreCompatibility(loaded: LoadedSavedDailyGame | null) {
      const allow = !signedCompletion && compatibilityCompletedResultEligibility(loaded, puzzle.pitches.length);
      persistenceSession.setCompletionPolicy(allow);
      restoreRef.current(loaded);
    }
  }, [sessionKey, serverOwned, signedCompletion, requireFreshOwnerRestore]);

  useEffect(() => {
    if (serverOwned || !hasLoadedSavedState || !persistenceSession.canPersist({
      renderAccess: access,
      renderSessionKey: sessionKey,
      renderReadySessionKey: readySessionKey,
    })) return;

    const storage = gameStorage();
    if (signedCompletion) {
      // Signed result delivery is independent of the mutable gameplay save.
      // Never call legacy completed or per-batter delivery in this cohort.
      saveDailyGame(puzzle, saveInput, storage);
      return;
    }
    if (access === 'compatibility') {
      if (saveDailyGame(puzzle, saveInput, storage)) {
        completedResultRef.current(persistenceSession.getCompletionPolicy());
      }
      return;
    }

    const current = persistenceSession.getContribution();
    const runtime = persistenceSession.getCommitRuntime();
    if (runtime === null) return;

    const commit = persistGameplayThenFreezeDailyAtBats({
      persistGameplay: () => saveDailyGame(puzzle, saveInput, storage),
      contribution: current,
      identity: runtime.identity,
      saveInput,
      freezeObservation: input => runtime.resultClient.freezeObservation(input),
    });

    if (!commit.saved) {
      persistenceSession.failCurrentGameplaySave(current);
      return;
    }
    if (commit.freezeFailure !== null) {
      persistenceSession.failCurrentContribution(current);
      return;
    }

    const deliveryForCommit = commit.deliveryPitchNumbers.length === 0
      ? null
      : persistenceSession.getMatchingDeliverySession(current);
    if (commit.deliveryPitchNumbers.length > 0 && deliveryForCommit === null) {
      persistenceSession.failCurrentContribution(current);
      return;
    }

    completedResultRef.current(persistenceSession.getCompletionPolicy());

    if (deliveryForCommit === null) return;
    const expected = current;
    for (const pitchNumber of commit.deliveryPitchNumbers) {
      void deliveryForCommit.deliverObservation(pitchNumber).then((result) => {
        if (isContributionDeliveryFailure(result)) {
          persistenceSession.failCurrentContribution(expected);
        }
      });
    }
    void deliveryForCommit.retryPending({
      excludePitchNumbers: commit.deliveryPitchNumbers,
    }).then((results) => {
      if (results.some(isContributionDeliveryFailure)) {
        persistenceSession.failCurrentContribution(expected);
      }
    });
  }, [
    access,
    serverOwned,
    signedCompletion,
    hasLoadedSavedState,
    persistenceSession,
    readySessionKey,
    rulesetVersion,
    sessionKey,
    saveInput.atBatState,
    saveInput.currentPitchIndex,
    saveInput.gameState,
    saveInput.pendingAdvance,
    saveInput.progressionToken,
    saveInput.scorecardAnswers,
  ]);

  function gameStorage() {
    // Scope the underlying storage before the existing mode adapter; never
    // read historical unscoped data for a signed cohort.
    if (!signedCompletion) return getDailyModeStorage(rulesetVersion, undefined, puzzle.id);
    try { return getDailyModeStorage(rulesetVersion, scopedSignedGameStorage(globalThis.localStorage, signedSaveScope), puzzle.id); }
    catch { return null; }
  }

  function resetPersistedState(): boolean {
    if (!persistenceSession.canPersist({
      renderAccess: access,
      renderSessionKey: sessionKey,
      renderReadySessionKey: readySessionKey,
    })) return false;

    if (!signedCompletion) persistenceSession.resetContributionForCurrentAccess();
    clearSavedDailyGame(puzzle, gameStorage());
    return true;
  }

  const currentSession = persistenceSession.isActiveSession(sessionKey);
  const comparisonExcludedResultId = currentSession
    && comparisonExclusion?.sessionKey === sessionKey
    ? comparisonExclusion.resultId
    : null;
  return {
    access: serverOwned ? 'owner' : currentSession ? access : 'checking',
    contribution: currentSession ? contribution : null,
    comparisonExcludedResultId,
    resetPersistedState,
  };
}

function isContributionDeliveryFailure(state: DailyAtBatDeliveryState): boolean {
  return state === 'conflict'
    || state === 'rejected'
    || state === 'stale'
    || state === 'unavailable'
    || state === 'not_started';
}

function loadCompatible(
  puzzle: DailyPublicPuzzle,
  rulesetVersion: DailyRulesetVersion,
  initialProgressionToken: string,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
): LoadedSavedDailyGame | null {
  const loaded = loadSavedDailyGameWithProvenance(puzzle, initialProgressionToken, storage);
  return loaded !== null
    && isDailyModeSaveCompatible(rulesetVersion, loaded.savedGame.gameState.rulesetVersion, puzzle.id)
    ? loaded
    : null;
}

function compatibilityCompletedResultEligibility(
  loaded: LoadedSavedDailyGame | null,
  totalAtBats: number,
): boolean {
  return loaded === null || canCreateCompletedResultFromLoadedSave({
    savedGame: loaded.savedGame,
    totalAtBats,
    completedAtBatFactsAreNative: loaded.completedAtBatFactsAreNative,
  });
}
