'use client';

import { rememberCustomReturn } from '../customAccountReturn';
import { useGameEntry } from '../useGameLibrary';
import React, { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import {
  createCustomLineupV2BrowserTransport, CustomLineupV2TransportError,
  type CustomLineupV2BrowserState, type CustomLineupV2BrowserResolution,
} from '../customLineupV2BrowserTransport';
import { rememberCompletedGuestCustom } from '../browserCompletedGameHistory';
import { useAccountLineupContext } from '../components/AccountLineupGate';
import { createDailyGameplayRequestController } from '../dailyGameplayRequestController';
import { CustomLineupScorecard } from './CustomLineupScorecard';
import { CustomLineupCompletedResults } from './CustomLineupCompletedResults';
import { AtBatCard } from '../components/AtBatCard';
import { CustomLineupLeaderboard } from './CustomLineupLeaderboard';
import { RefinedGameFooter } from '../components/DailyGameplayFooter';
import { ActiveLeaderboardDisclosure } from '../components/DailyNineLeaderboard';
import { createDailyScorecardPoints } from '../dailyScorecard';
import { DailyGameplayHeader } from '../components/DailyGameplayHeader';
import { getDailyAtBatPoints } from '@initial-baseball/engine';
import { createDailyNineAtBatComparisonState } from '../dailyNineAtBatComparisonState';
import { useCustomActiveComparison } from './useCustomActiveComparison';
import { revealLocal, restoreDepth, terminalFact, type Active } from './customAttempt';

type Candidate = { playerId: string; displayName: string };
function errorMessage(error: unknown): string {
  if (error instanceof CustomLineupV2TransportError) {
    if (error.kind === 'not_found') return 'This lineup is not available.';
    if (error.kind === 'unsupported_browser') return 'Update your browser to play this lineup.';
    if (error.kind === 'invalid_credential') return 'This browser cannot access that attempt.';
    if (error.kind === 'account_admissions_paused') return 'New account games are temporarily paused. Your saved games are still available.';
    if (error.kind === 'account_attempt_conflict') return 'More than one saved game exists for this lineup. Your progress is preserved. Reopen the game in its original browser.';
    if (error.kind === 'completed') return 'This lineup is already finished in this browser.';
  }
  return 'Could not reach the game server. Your saved progress has not been reset.';
}
type Terminal = Extract<CustomLineupV2BrowserResolution, { kind: 'terminal' }>;

/** Server-authoritative, same-browser Custom v2 game. A refresh reopens the
 * durable first attempt; local state is display-only and never authoritative.
 */
export function CustomLineupGame({
  puzzleId, accountOrigin = null, displayTitle = null, creatorAlias = null, completionDisplayEnabled = false, comparisonEnabled = false,
}: {
  puzzleId: string; accountOrigin?: string | null; displayTitle?: string | null; creatorAlias?: string | null; completionDisplayEnabled?: boolean; comparisonEnabled?: boolean;
}): JSX.Element {
  const context = useAccountLineupContext();
  if (context?.result) {
    const result = context.result;
    if (result.lineupId !== puzzleId || result.lineupDate !== null) return <p role="status">Your result is saved. Scorecard unavailable.</p>;
    const answers = Object.fromEntries((context.completedDetails?.resolvedNames ?? []).map((name, index) => [index + 1, name]));
    return <main className="page-shell"><div className="daily-card">
      <DailyGameplayHeader hideHelp howTo={<></>} identity={<div className="compact-puzzle-identity">
        <h1>{displayTitle ?? result.lineupTitle}</h1>{creatorAlias !== null && <p className="compact-puzzle-meta">Created by {creatorAlias}</p>}
      </div>} />
      <div className="game-shell game-shell-completed-refined">
        {context.completedDetails?.resolvedNames == null && <p role="status">Player reveals are temporarily unavailable.</p>}
        <CustomLineupCompletedResults puzzleId={puzzleId} displayTitle={displayTitle ?? result.lineupTitle} atBats={result.atBats} completedAtBats={result.atBats}
          answers={answers} strikeLimit={result.strikeLimit} admission={result.populationAdmitted ? 'saved' : 'private'}
          retryAdmission={() => {}} comparisonEnabled={comparisonEnabled} completionDisplayEnabled={false}
          verifiedSnapshot={context.completedDetails?.customSnapshot ?? null} />
      </div><footer className="custom-lineup-footer"><a href="/" aria-label="Initial Baseball home">Daily Nine</a></footer>
    </div></main>;
  }
  // A different puzzle is a different browser request/state lifetime.
  return <CustomLineupGameSession key={puzzleId} puzzleId={puzzleId} accountOrigin={accountOrigin}
    displayTitle={displayTitle} creatorAlias={creatorAlias} completionDisplayEnabled={completionDisplayEnabled} comparisonEnabled={comparisonEnabled} />;
}

function CustomLineupGameSession({ puzzleId, accountOrigin, displayTitle, creatorAlias, completionDisplayEnabled, comparisonEnabled }: {
  puzzleId: string; accountOrigin: string | null; displayTitle: string | null; creatorAlias: string | null; completionDisplayEnabled: boolean; comparisonEnabled: boolean;
}): JSX.Element {
  const context = useAccountLineupContext();
  const expectedAccount = context?.accountId;
  const saveScope = context?.saveScope;
  const client = useMemo(() => createCustomLineupV2BrowserTransport(undefined, undefined, true, expectedAccount), [expectedAccount]);
  // Reuse Daily's synchronous single-flight/generation fence, not React's async busy flag.
  const requests = useMemo(() => createDailyGameplayRequestController(), []);
  const [game, setGame] = useState<CustomLineupV2BrowserState | null>(null);
  const [retired, setRetired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [wrong, setWrong] = useState<Candidate[]>([]);
  const [gaveUp, setGaveUp] = useState(false);
  const [anchor, setAnchor] = useState<Active | null>(null);
  const open = useCallback((snapshot: CustomLineupV2BrowserState) => {
    const active = snapshot.attemptMode === 'reserved' ? snapshot : null;
    setAnchor(active);
    setGame(active ? restoreDepth(active, saveScope) : snapshot);
  }, [saveScope]);
  const [terminal, setTerminal] = useState<Terminal | null>(null);
  const [admission, setAdmission] = useState<'idle'|'saving'|'saved'|'private'|'error'>('idle');

  const restore = useCallback(() => {
    // Refresh and terminal continuation supersede all older callbacks, including
    // their errors and finally handlers. Server commits remain authoritative.
    requests.invalidate();
    setRetired(false);
    setLoading(true);
    setBusy(false);
    setError(null);
    setGame(null);
    setTerminal(null);
    setAdmission('idle');
    setSelected(null);
    setQuery('');
    setWrong([]);
    void requests.request({
      execute: () => client.bootstrap(puzzleId),
      onStart: () => {},
      onSuccess: snapshot => {
        setAnswers(snapshot.attemptMode === 'creator_preview' ? {} : snapshot.resolvedAnswers ?? {});
        open(snapshot);
      },
      onError: err => {
        if (err instanceof CustomLineupV2TransportError && err.kind === 'lineup_retired') setRetired(true);
        else setError(errorMessage(err));
      },
      onSettled: () => { setLoading(false); },
    });
  }, [client, puzzleId, requests, open]);

  useEffect(() => {
    restore();
    return () => { requests.invalidate(); };
  }, [requests, restore]);

  const submitCompletion = useCallback(() => {
    void requests.request({
      execute: async () => {
        const status = await client.submit(puzzleId);
        // A successful guest save survives even a stale UI callback/remount.
        if (expectedAccount === null && game?.attemptMode === 'completed' && status !== 'private') {
          try { rememberCompletedGuestCustom(localStorage, { puzzleId, title: displayTitle ?? 'Custom Lineup',
            completedAt: game.completedAt, strikeLimit: game.strikeLimit, facts: game.completedAtBats }); }
          catch { /* Device history is optional; server admission remains authoritative. */ }
        }
        return status;
      },
      onStart: () => { setAdmission('saving'); },
      onSuccess: status => { setAdmission(status === 'private' ? 'private' : 'saved'); },
      onError: () => { setAdmission('error'); },
      onSettled: () => {},
    });
  }, [client, puzzleId, requests, expectedAccount, game, displayTitle]);
  useEffect(() => {
    if (game?.attemptMode === 'completed') submitCompletion();
  }, [game?.attemptMode, submitCompletion]);

  useEffect(() => {
    if (!anchor || terminal) return;
    const sync = () => {
      const restored = restoreDepth(anchor, saveScope);
      setGame(current => current?.attemptMode === 'reserved'
        && current.hintBundle.pitchNumber === anchor.hintBundle.pitchNumber
        && current.attemptProgress.strikeCount === anchor.attemptProgress.strikeCount
        && restored.hintBundle.revealedCount > current.hintBundle.revealedCount ? restored : current);
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [anchor, terminal, saveScope]);

  function onFailure(err: unknown): void {
    if (err instanceof CustomLineupV2TransportError
      && (err.kind === 'conflict' || err.kind === 'completed')) {
      restore(); // A different tab may have committed an action.
    } else {
      setError(errorMessage(err));
    }
  }
  function revealHint(): void {
    if (!anchor || game?.attemptMode !== 'reserved' || game.hintBundle.revealedCount >= 4 || busy) return;
    setGame(revealLocal(anchor, game, saveScope));
    setError(null);
  }
  function resolve(action: { submittedPlayerId: string } | { giveUp: true }): void {
    if (game?.attemptMode !== 'reserved' || busy || terminal !== null) return;
    const synced = anchor && restoreDepth(anchor, saveScope);
    if (synced && synced.hintBundle.revealedCount > game.hintBundle.revealedCount) {
      setGame(synced);
      setError('Hints changed in another tab. Check the clues and try again.');
      return;
    }
    const token = game.progressionToken;
    const currentPitch = game.attemptProgress.completedAtBats.length + 1;
    void requests.request({
      execute: () => client.resolve(puzzleId, token, currentPitch, game.atBats.length, action),
      onStart: () => { setGaveUp('giveUp' in action); setBusy(true); setError(null); },
      onSuccess: outcome => {
        if (outcome.kind === 'incorrect') {
          if (!outcome.hintBundle || outcome.hintBundle.revealedCount !== game.hintBundle.revealedCount
            || outcome.strikeCount !== game.attemptProgress.strikeCount + 1) return restore();
          open({ ...game, progressionToken: outcome.progressionToken, hintBundle: outcome.hintBundle,
            attemptProgress: { ...game.attemptProgress, strikeCount: outcome.strikeCount } });
          if (selected) setWrong(previous => [...previous, selected]);
          setSelected(null); setQuery('');
          setError('Incorrect. Try another player or reveal a clue.');
        } else {
          setAnswers(current => ({ ...current, [currentPitch]: outcome.reveal.displayName }));
          setTerminal(outcome);
          setSelected(null); setQuery('');
        }
      },
      onError: onFailure,
      onSettled: () => { setBusy(false); },
    });
  }

  const facts = game?.attemptMode === 'reserved' ? game.attemptProgress.completedAtBats
    : game?.attemptMode === 'completed' ? game.completedAtBats : [];
  const pitches = game?.atBats ?? [];
  const currentPitch = game?.attemptMode === 'reserved' ? facts.length + 1 : null;
  const fact = game?.attemptMode === 'reserved' && terminal ? terminalFact(game, terminal, gaveUp) : null;
  function advance() {
    if (game?.attemptMode !== 'reserved' || !terminal || !fact) return;
    if (!terminal.hintBundle) return restore();
    open({ ...game, progressionToken: terminal.progressionToken, hintBundle: terminal.hintBundle,
      attemptProgress: { strikeCount: 0, completedAtBats: [...facts, fact] } });
    setWrong([]); setTerminal(null); setError(null);
  }
  const finished = game?.attemptMode === 'completed';
  useGameEntry(expectedAccount ?? null, game?.attemptMode === 'reserved' || game?.attemptMode === 'completed' ? {
    id:puzzleId, date:null, title:displayTitle ?? 'Custom Lineup', total:pitches.length,
    at:Math.min(facts.length + 1,pitches.length),
    state:game.attemptMode === 'completed' || terminal?.completed ? 'complete'
      : facts.length || terminal || game.hintBundle.revealedCount || game.attemptProgress.strikeCount ? 'active' : 'opened',
  } : null);
  const compareDuringPlay = comparisonEnabled && game?.attemptMode === 'reserved';
  const peers = useCustomActiveComparison(puzzleId, compareDuringPlay ? pitches.length : null);
  const terminalPoints = fact ? getDailyAtBatPoints({ ...fact, rulesetVersion: 'points-v4' }) : null;
  const terminalPeer = fact && peers.comparisons[fact.pitchNumber];
  const totalPoints = Object.values(createDailyScorecardPoints([...facts], 'points-v4'))
    .reduce((sum, points) => sum + points, 0) + (terminalPoints ?? 0);
  const terminalComparison = createDailyNineAtBatComparisonState(
    terminalPeer || { status: peers.status === 'unavailable' ? 'unavailable' : 'loading' },
    compareDuringPlay ? terminalPoints : null,
  );
  if (retired) {
    // Only reached after a browser bootstrap. Match the navigation's exact origin.
    const accountAvailable = !!accountOrigin && accountOrigin === window.location.origin;
    return <main className="page-shell">
      <section className="custom-retired" role="status">
        <h1>Lineup unavailable</h1>
        <p>This lineup is no longer available to new players.</p>
        <p>{accountAvailable ? 'Already started? Sign in to the account you used or return to the same browser.'
          : 'Already started? Return to the browser you used to play.'}</p>
        {accountAvailable && <a href="/account" onClick={() => rememberCustomReturn('/custom/' + puzzleId)}>
          {expectedAccount ? 'My Account' : 'Sign in'}
        </a>}
        <a href="/archive">Explore other lineups</a>
      </section>
    </main>;
  }
  return (
    <main className="page-shell">
      <div className="daily-card">
        <DailyGameplayHeader hideHelp howTo={<></>} identity={
          <div className="compact-puzzle-identity">
            <h1>{displayTitle ?? 'Custom Lineup'}</h1>
            {creatorAlias === null ? null : <p className="compact-puzzle-meta">Created by {creatorAlias}</p>}
          </div>} />
        {loading ? <p className="custom-lineup-status" role="status">Opening your lineup…</p> : null}
        {!loading && game === null ? (
          <section className="custom-lineup-panel" role="alert">
            <h2>Lineup unavailable</h2>
            <p>{error ?? 'This game could not be opened.'}</p>
            <button type="button" className="custom-lineup-primary" onClick={() => { void restore(); }}>
              Try again
            </button>
          </section>
        ) : null}
        {!loading && game !== null ? (
          <div data-active-lineup={game.attemptMode === 'reserved' ? '' : undefined} className={finished ? "game-shell game-shell-completed-refined" : "game-shell game-shell-refined"}>
            {game.attemptMode !== 'creator_preview' && !finished && <CustomLineupScorecard answers={answers} strikeLimit={game.strikeLimit}
              strikeCount={game.attemptMode === 'reserved' ? game.attemptProgress.strikeCount : 0}
              atBats={pitches} completedAtBats={fact ? [...facts, fact] : facts}
              currentPitch={fact ? null : currentPitch} showCompletedSummary={false}
              {...(compareDuringPlay ? { comparisons: peers.comparisons, completedComparison: peers.gameAverage } : {})} />}
            {game.attemptMode === 'creator_preview' ? (
              <section className="custom-lineup-panel">
                <span className="custom-lineup-kicker">Creator preview</span>
                <h2>Your lineup</h2>
                <p>Creator plays are excluded from competitive results.</p>
                {!comparisonEnabled ? <a href="/account/creations">My Creations</a> : expectedAccount !== null ? <a className="creator-account-secondary" href={'/account/creations/'+puzzleId}>View lineup &amp; stats</a> :
                  <a href="/account">Sign in with the creator account to view your lineup.</a>}
              </section>
            ) : finished ? (
              <CustomLineupCompletedResults puzzleId={puzzleId} displayTitle={displayTitle} atBats={pitches} completedAtBats={facts}
                answers={answers} strikeLimit={game.strikeLimit} admission={admission}
                retryAdmission={submitCompletion} comparisonEnabled={comparisonEnabled}
                completionDisplayEnabled={completionDisplayEnabled} />
            ) : game.attemptMode === 'reserved' ? (
                <AtBatCard key={currentPitch} atBat={pitches[facts.length]!} rulesetVersion="points-v4"
                  hintLayout={game.hintBundle.hints.map(h => ({ hintType: h.hintType, displayLabel: h.hintLabel }))}
                  state={{ query, selectedPlayerId: selected?.playerId ?? null, wrongGuesses: wrong,
                    revealCount: game.hintBundle.revealedCount,
                    revealedHints: game.hintBundle.hints.slice(0, game.hintBundle.revealedCount),
                    strikeCount: game.attemptProgress.strikeCount, submittedResult: terminal?.result ?? null,
                    reveal: terminal?.reveal ?? null }}
                  requestPending={busy} giveUpPending={busy && gaveUp} requestError={error}
                  terminalAwardedPoints={terminalPoints}
                  comparison={terminalComparison} practiceOnly={!compareDuringPlay}
                  nextActionLabel={terminal?.completed ? 'View results' : 'Next At Bat'}
                  onQueryChange={value => { setQuery(value); setSelected(null); }}
                  onSelectPlayer={player => { setSelected(player); setQuery(player.displayName); }}
                  onRevealHint={revealHint} onGiveUp={() => resolve({ giveUp: true })}
                  onSubmit={() => { if (selected) resolve({ submittedPlayerId: selected.playerId }); }}
                  onNextPitch={advance} />
            ) : null}
            {game.attemptMode === 'reserved' && <RefinedGameFooter totalPoints={totalPoints}>
              {compareDuringPlay && <ActiveLeaderboardDisclosure>
                <CustomLineupLeaderboard snapshot={peers.snapshot} status={peers.status === 'unavailable' ? 'unavailable' : 'loading'} />
              </ActiveLeaderboardDisclosure>}
            </RefinedGameFooter>}
          </div>
        ) : null}
        <footer className="custom-lineup-footer">
          <a href="/" aria-label="Initial Baseball home">Daily Nine</a>
          <span>One attempt per browser · Points-v4</span>
        </footer>
      </div>
    </main>
  );
}
