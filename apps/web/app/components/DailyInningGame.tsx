'use client';
import { useGameEntry } from '../useGameLibrary';
import { AccountCompletedDailyGame } from './AccountCompletedDailyGame';
import { restorePrimaryAccountGameOnOwnership } from '../restorePrimaryAccountGame';
import { useAccountLineupContext, useAccountLineupRefresh } from './AccountLineupGate';
import { signedGameResultId } from '../signedGameCompletionOutbox';
import { useSignedGameCompletion, signedGameResolutionTransport } from '../useSignedGameCompletion';
import { useCompletedEditionHistory } from '../useCompletedEditionHistory';
import React, { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { formatDailyShareText, type PlayerSearchResult } from '@initial-baseball/engine';
import {
  POINTS_V4_DAILY_RULESET_VERSION, isDailyPointsRulesetVersion,
  type DailyAtBatResolution, type DailyGameState, type DailyGuessResult, type DailyPublicPuzzle,
} from '@initial-baseball/shared';
import { type PendingAtBatAdvance, resolveDailyTerminalAtBat } from '../dailyAtBatResolution';
import { revealNextHintFromBundle } from '../dailyHintBundle';
import type { LoadedSavedDailyGame, SavedDailyGame } from '../dailyLocalStorage';
import { createDailySavedGameRestoreController } from '../dailySavedGameRestoreController';
import { useDailyGameplayPersistence } from '../useDailyGameplayPersistence';
import { createCompletedDailyShareResult } from '../dailyCompletedShareResult';
import { officialShareHeading } from '../officialLineupDisplay';
import { requireHintBundle, requireReveal } from '../dailyRuntimeResponseRequirements';
import { createOfficialDailyEditionHttpTransport } from '../officialDailyEditionHttpTransport';
import { restoreCompetitiveWrongGuessesSafely, saveCompetitiveHintSafely, saveCompetitiveWrongGuessesSafely } from '../competitiveDailyLocalHint';
import type { restoreCompetitiveScorecard } from '../restoreCompetitiveScorecard';
import { createOfficialDailyCompetitiveHttpTransport } from '../officialDailyCompetitiveHttpTransport';
import { createOfficialEditionResolutionTransport } from '../officialEditionResolutionTransport';
import type { CanonicalRevealViewModel } from '../canonicalRevealViewModel';
import { type DailyAtBatUiState, createInitialAtBatUiState, createInitialDailyGameState, withConfirmedIncorrectGuess } from '../dailyClientState';
import type { DailyBootstrapRulesetVersion, DailyHintBundle } from '../dailyRuntimeContracts';
import { createDailyScorecardPoints, type DailyScorecardAnswers } from '../dailyScorecard';
import { createDailyNineInningScoreboardPresentation } from '../dailyNineInningScoreboardPresentation';
import { isYourNineEnabled } from '../dailyNineYourNineLayout';
import { useCompletedDailyResultSubmission } from '../useCompletedDailyResultSubmission';
import { useDailyGameplayResolutionRequests } from '../useDailyGameplayResolutionRequests';
import { useDailyGameComparisons } from '../useDailyGameComparisons';
import { AtBatCard } from './AtBatCard';
import { DailyTutorialReady } from './DailyHowToDialog';
import { DailyBannerHelp } from './DailyBannerHelp';
import { DailyGameplayHeader, renderDailyHeaderProgress, type DailyGameplayHeaderContent } from './DailyGameplayHeader';
import { AtBatProgressTracker } from './AtBatProgressTracker';
import { DailyScorebug } from './DailyScorebug';
import { DailyActiveHintsRecovery, GameCompleteView } from './GameCompleteView';
import { DailyGameplayFooter } from './DailyGameplayFooter';
import { DailyGameplayOwnershipMessage } from './DailyGameplayOwnershipMessage';
import { InningScoreboard } from './InningScoreboard';
import { PitchResultList } from './PitchResultList';
import { isArchiveDailyPuzzleId } from '../dailyModeStorage';
import { isSecondaryOfficialDailyEditionId } from '../dailyGameplayPersistenceAuthority';
type DailyInningGameProps = {
  header?: DailyGameplayHeaderContent;
  headerProgressTarget?: HTMLDivElement | null;
  puzzle: DailyPublicPuzzle;
  rulesetVersion: DailyBootstrapRulesetVersion;
  initialProgressionToken: string;
  initialHintBundle: DailyHintBundle;
  archivePath?: string;
  signedCompletion?: boolean;
  officialEditionPractice?: boolean;
  editionTitle?: string | undefined;
  competitiveCard?: Extract<ReturnType<typeof restoreCompetitiveScorecard>, { status: 'active' }>;
  onCompetitiveActionFailure?: () => void;
};
export function DailyInningGame(props: DailyInningGameProps): JSX.Element {
  const context = useAccountLineupContext();
  if (context?.result) return <AccountCompletedDailyGame puzzle={props.puzzle} result={context.result}
    details={context.completedDetails} accountId={context.accountId} header={props.header} archivePath={props.archivePath} />;
  return <DailyInningGameSession {...props} />;
}
function DailyInningGameSession({
  header, headerProgressTarget,
  puzzle, rulesetVersion,
  initialProgressionToken, initialHintBundle,
  archivePath,
  signedCompletion = false,
  editionTitle, officialEditionPractice = false, competitiveCard, onCompetitiveActionFailure,
}: DailyInningGameProps): JSX.Element {
  const accountContext = useAccountLineupContext();
  const refreshAccountGame = useAccountLineupRefresh();
  const archive = isArchiveDailyPuzzleId(puzzle.id);
  const editionPractice = officialEditionPractice && isSecondaryOfficialDailyEditionId(puzzle.id);
  const competitive = competitiveCard !== undefined;
  const competitiveAnchor = useRef(competitiveCard?.bootstrap.progressionToken ?? '');
  const isolatedEdition = editionPractice || competitive;
  const editionTransport = useMemo(() => competitive ? createOfficialDailyCompetitiveHttpTransport(puzzle.id)
    : editionPractice ? createOfficialDailyEditionHttpTransport(puzzle.id) : null, [competitive, editionPractice, puzzle.id]);
  const editionResolution = useMemo(() => editionTransport === null
    ? undefined : createOfficialEditionResolutionTransport(puzzle.id, editionTransport, competitive),
    [editionTransport, puzzle.id, competitive]);
  const [gameState, setGameState] = useState<DailyGameState>(() => competitiveCard?.gameState ?? createInitialDailyGameState(puzzle, rulesetVersion));
  const [scorecardAnswers, setScorecardAnswers] = useState<DailyScorecardAnswers>(competitiveCard?.scorecardAnswers ?? {});
  const [currentPitchIndex, setCurrentPitchIndex] = useState(competitiveCard?.gameState.completedAtBats.length ?? 0);
  const [atBatState, setAtBatState] = useState<DailyAtBatUiState>(() => ({
    ...createInitialAtBatUiState(), strikeCount: competitiveCard?.strikeCount ?? 0,
    revealCount: initialHintBundle.revealedCount,
    revealedHints: initialHintBundle.hints.slice(0, initialHintBundle.revealedCount),
    ...(competitiveCard ? { wrongGuesses: restoreCompetitiveWrongGuessesSafely(
      puzzle.id, competitiveCard.bootstrap.progressionToken, competitiveCard.strikeCount,
    ) } : {}),
  }));
  const [pendingAdvance, setPendingAdvance] = useState<PendingAtBatAdvance | null>(null);
  const [progressionToken, setProgressionToken] = useState(initialProgressionToken);
  const [hintBundle, setHintBundle] = useState<DailyHintBundle | null>(initialHintBundle);
  const [hasLoadedSavedState, setHasLoadedSavedState] = useState(competitive);
  const [bundlePending, setBundlePending] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const resolutionRequests = useDailyGameplayResolutionRequests((message, code) => {
    setRequestError(message);
    if (code === 'game_conflict' && signedCompletion && accountContext?.accountId && refreshAccountGame) refreshAccountGame();
    if (message !== null && competitive) onCompetitiveActionFailure?.();
  }, editionResolution ?? (signedCompletion ? signedGameResolutionTransport(accountContext?.accountId ?? null, { puzzleId: puzzle.id, puzzleDate: puzzle.puzzleDate, puzzleNumber: puzzle.puzzleNumber }) : undefined));
  const [savedGameRestoreController] = useState(() => createDailySavedGameRestoreController(
    editionTransport === null ? undefined : token => editionTransport.hints(token),
  ));
  const currentPitch = puzzle.pitches[currentPitchIndex] ?? null;
  const displayedCompletedAtBats = pendingAdvance?.completedAtBats ?? gameState.completedAtBats;
  const scorecardPoints = useMemo(
    () => createDailyScorecardPoints(displayedCompletedAtBats, gameState.rulesetVersion),
    [displayedCompletedAtBats, gameState.rulesetVersion],
  );
  const completedResultSubmission = useCompletedDailyResultSubmission(hasLoadedSavedState && !competitive && !signedCompletion, gameState);
  const gameplayPersistence = useDailyGameplayPersistence({
    serverOwned: competitive,
    signedCompletion,
    signedSaveScope: accountContext?.saveScope ?? '',
    requireFreshOwnerRestore: signedCompletion && accountContext?.accountId != null && (accountContext.primaryContinuityEnabled === true || accountContext.primaryCheckpoint !== undefined),
    puzzle,
    rulesetVersion,
    initialProgressionToken,
    hasLoadedSavedState,
    saveInput: {
      currentPitchIndex,
      gameState,
      atBatState,
      pendingAdvance,
      progressionToken,
      scorecardAnswers,
    },
    onRestore: restoreLoadedGame,
    onPersistenceSessionInvalidated: resolutionRequests.invalidate,
    submitCompletedResultCreationIfEligible: completedResultSubmission.submitCreationIfEligible,
  });
  const primaryLeaderboard = !archive && !isolatedEdition && gameState.rulesetVersion === POINTS_V4_DAILY_RULESET_VERSION;
  const performanceLayout = isYourNineEnabled(gameState.rulesetVersion);
  const isGameComplete = gameState.points.completed || gameState.score.completed || currentPitchIndex >= puzzle.pitches.length;
  const started = currentPitchIndex > 0 || pendingAdvance || atBatState.revealCount || atBatState.strikeCount;
  const [tutorialReady, setTutorialReady] = useState(false);
  const waitForHelp = primaryLeaderboard && performanceLayout && header?.deferScoresDuringTutorial && !started && !isGameComplete && !tutorialReady;
  const comparisonExcludedResultId = competitive ? null : signedCompletion
    ? signedGameResultId(progressionToken) : gameplayPersistence.comparisonExcludedResultId;
  const { completedComparison, scorecardComparisons, atBatComparisonState } = useDailyGameComparisons({
    puzzle, gameState, pendingAdvance, currentPitch, submittedResult: atBatState.submittedResult,
    comparisonExcludedResultId, hasLoadedSavedState: hasLoadedSavedState && !waitForHelp, editionPractice,
  });
  useEffect(() => () => savedGameRestoreController.invalidate(), [savedGameRestoreController]);
  useGameEntry(accountContext?.accountId ?? null, hasLoadedSavedState && !archive && gameState.rulesetVersion === POINTS_V4_DAILY_RULESET_VERSION && (started || isGameComplete) ? {
    id:puzzle.id, date:puzzle.puzzleDate, title:editionTitle || 'Daily Nine #' + puzzle.puzzleNumber,
    total:puzzle.pitches.length, at:Math.min(currentPitchIndex+1,puzzle.pitches.length), state:isGameComplete || pendingAdvance?.points.completed ? 'complete' : 'active',
  } : null);
  const signedDelivery = useSignedGameCompletion(signedCompletion, progressionToken, hasLoadedSavedState
    && (isGameComplete || pendingAdvance?.points.completed === true || pendingAdvance?.score.completed === true), { puzzleId: puzzle.id, puzzleDate: puzzle.puzzleDate, puzzleNumber: puzzle.puzzleNumber });
  const requestPending = resolutionRequests.pendingAction !== null;
  const isRestoringActiveHints = hasLoadedSavedState && hintBundle === null
    && pendingAdvance === null && !isGameComplete;
  const shareResult = useMemo(
    () => createCompletedDailyShareResult(gameState, isGameComplete, archivePath),
    [gameState, isGameComplete, archivePath],
  );
  useCompletedEditionHistory(competitive ? editionTitle : undefined, shareResult ? gameState : null);
  if (gameplayPersistence.access === 'checking'
    || gameplayPersistence.access === 'follower'
    || gameplayPersistence.access === 'blocked') {
    return withHeader(<DailyGameplayOwnershipMessage access={gameplayPersistence.access} />);
  }
  if (shareResult !== null) {
    const completedInningScoreboard = isDailyPointsRulesetVersion(gameState.rulesetVersion) && !performanceLayout
      ? createDailyNineInningScoreboardPresentation({
          pitches: puzzle.pitches,
          currentPitchNumber: null,
          rulesetVersion: gameState.rulesetVersion,
          atBatPoints: scorecardPoints,
          atBatComparisons: scorecardComparisons.comparisons,
          totalPoints: gameState.points.points,
          completedComparison: completedComparison.state,
        })
      : undefined;
    const heading = !archive && isDailyPointsRulesetVersion(gameState.rulesetVersion)
      ? officialShareHeading(gameState.puzzle, isolatedEdition ? { title: editionTitle, practice: editionPractice } : 'primary')
      : undefined;
    return withHeader(
      <GameCompleteView
        practiceOnly={editionPractice}
        {...(signedCompletion ? { deliveryStatus: signedDelivery.status } : {})}
        scorecardAnswers={scorecardAnswers}
        shareResult={shareResult}
        shareText={`${archive ? 'Archive beta\n' : ''}${formatDailyShareText(shareResult, heading)}`}
        comparison={completedComparison.state}
        atBatPoints={scorecardPoints}
        atBatComparisons={scorecardComparisons.comparisons}
        {...(completedInningScoreboard !== undefined ? { inningScoreboard: completedInningScoreboard } : {})}
        leaderboard={competitive ? { puzzle, officialEdition: true } : signedCompletion ? {
          puzzle, signedPrimary: true, deliveryStatus: signedDelivery.status, expectedAccountId: accountContext?.accountId ?? null,
        } : primaryLeaderboard ? {
          puzzle, completedAtBats: gameState.completedAtBats,
          attemptId: gameplayPersistence.contribution?.status === 'active' ? gameplayPersistence.contribution.attemptId : null,
        } : undefined}
      />
    );
  }
  if (isRestoringActiveHints) {
    return withHeader(<DailyActiveHintsRecovery pending={bundlePending} error={requestError} onReset={handleResetToday} {...(accountContext?.primaryCheckpoint ? {retryLabel:'Refresh saved game'} : {})} />);
  }
  if (currentPitch === null || (hintBundle === null && pendingAdvance === null)) {
    return withHeader(<div className="game-shell" />);
  }
  const activePitch = currentPitch;
  const displayedPoints = pendingAdvance?.points ?? gameState.points;
  const inningScoreboard = isDailyPointsRulesetVersion(gameState.rulesetVersion) && !performanceLayout
    ? createDailyNineInningScoreboardPresentation({
        pitches: puzzle.pitches,
        currentPitchNumber: activePitch.pitchNumber,
        rulesetVersion: gameState.rulesetVersion,
        atBatPoints: scorecardPoints,
        atBatComparisons: scorecardComparisons.comparisons,
        totalPoints: displayedPoints.points,
        completedComparison: completedComparison.state,
      })
    : null;
  const terminalPending = pendingAdvance?.points.completed === true || pendingAdvance?.score.completed === true;
  const terminalAwardedPoints = pendingAdvance === null
    ? null
    : pendingAdvance.points.points - gameState.points.points;
  const progress = gameState.rulesetVersion === POINTS_V4_DAILY_RULESET_VERSION
    ? <AtBatProgressTracker currentAtBat={activePitch.pitchNumber} completedAtBats={displayedCompletedAtBats.map(atBat => atBat.pitchNumber)} />
    : null;
  const atBatCard = (
    <AtBatCard key="at-bat"
    atBat={activePitch}
    rulesetVersion={gameState.rulesetVersion}
    state={atBatState}
    requestPending={requestPending}
    giveUpPending={resolutionRequests.pendingAction === 'give_up'}
    requestError={requestError}
    comparison={atBatComparisonState}
    practiceOnly={editionPractice}
    terminalAwardedPoints={terminalAwardedPoints}
    nextActionLabel={terminalPending ? 'View Results' : 'Next At Bat'}
    onQueryChange={(query) => {
      setAtBatState(currentState => ({
        ...currentState,
        query,
        selectedPlayerId: null,
        submittedResult: null,
      }));
      setRequestError(null);
    }}
    onSelectPlayer={(result: PlayerSearchResult) => {
      setAtBatState(currentState => ({
        ...currentState,
        query: result.displayName,
        selectedPlayerId: result.playerId,
        submittedResult: null,
      }));
    }}
    onRevealHint={handleRevealHint}
    onSubmit={() => { void handleSubmit(); }}
    onGiveUp={() => { void handleGiveUp(); }}
    onNextPitch={handleNextPitch}
  />
  );
  const scorecard = performanceLayout || gameState.completedPitchLines.length > 0 ? (
    <PitchResultList key="scorecard"
      practiceOnly={editionPractice}
      answers={scorecardAnswers}
      {...(performanceLayout ? {
        performanceLayout,
        puzzleNumber: puzzle.puzzleNumber,
        totalAtBats: puzzle.pitches.length,
        ...(pendingAdvance === null
          ? { currentAtBatNumber: activePitch.pitchNumber, currentAtBatInitials: activePitch.initials, strikeCount: atBatState.strikeCount }
          : { currentAtBatNumber: null }),
      } : {})}
      {...(isDailyPointsRulesetVersion(gameState.rulesetVersion) ? { points: scorecardPoints } : {})}
      comparisons={scorecardComparisons.comparisons}
      {...(isDailyPointsRulesetVersion(gameState.rulesetVersion) ? {
        totalPoints: displayedPoints.points,
        completedComparison: completedComparison.state,
      } : {})}
      pitchLines={performanceLayout ? (pendingAdvance?.pitchLines ?? gameState.completedPitchLines) : gameState.completedPitchLines}
      title="Completed At-bats"
      emptyLabel="No completed at-bats yet."
      compact
    />
  ) : null;
  return withHeader(
    <div data-active-lineup="" className={performanceLayout ? "game-shell game-shell-refined" : "game-shell"}>
      {!performanceLayout && !header && headerProgressTarget === undefined && progress}
      {!performanceLayout && renderDailyHeaderProgress(progress, headerProgressTarget)}
      {performanceLayout ? null : inningScoreboard === null ? (
        <DailyScorebug
          currentAtBat={activePitch.pitchNumber}
          totalAtBats={puzzle.pitches.length}
          rulesetVersion={gameState.rulesetVersion}
          summary={pendingAdvance?.score ?? gameState.score}
          points={displayedPoints}
          bases={pendingAdvance?.inning.bases ?? gameState.inning.bases}
        />
      ) : (
        <InningScoreboard {...inningScoreboard} />
      )}
      {performanceLayout ? [scorecard, atBatCard] : [atBatCard, scorecard]}
      <DailyGameplayFooter refined={performanceLayout} totalPoints={displayedPoints.points} puzzle={puzzle} officialEdition={competitive} signedPrimary={signedCompletion} showLeaderboard={competitive || (primaryLeaderboard && !waitForHelp)} />
    </div>,
    performanceLayout ? null : progress,
  );
  function withHeader(content: JSX.Element, progress: JSX.Element | null = null): JSX.Element {
    return header ? <><DailyGameplayHeader {...header} progress={progress} hideHelp={performanceLayout} />{content}
      {performanceLayout && <DailyBannerHelp>
        <DailyTutorialReady.Provider value={header.deferScoresDuringTutorial ? setTutorialReady : null}>{header.howTo}</DailyTutorialReady.Provider>
      </DailyBannerHelp>}</> : content;
  }
  async function handleSubmit(): Promise<void> {
    if (atBatState.selectedPlayerId === null) return;
    // Capture the actual selected player before an asynchronous response can arrive.
    const submittedPlayerId = atBatState.selectedPlayerId;
    const submittedDisplayName = atBatState.query.trim();
    await resolutionRequests.resolveAtBat({
      progressionToken,
      action: { submittedPlayerId },
      onSuccess: (response) => {
        competitiveAnchor.current = response.progressionToken;
        signedDelivery.capture(response);
        setProgressionToken(response.progressionToken);
        const { result } = response;
        if (result.kind === 'incorrect') {
          const nextBundle = requireHintBundle(response.hintBundle);
          setHintBundle(nextBundle);
          if (competitive) {
            saveCompetitiveWrongGuessesSafely(puzzle.id, response.progressionToken, nextBundle.revealedCount,
              [...(atBatState.wrongGuesses ?? []), { playerId: submittedPlayerId, displayName: submittedDisplayName }]);
          }
          setAtBatState(currentState => withConfirmedIncorrectGuess(
            currentState, result,
            { playerId: submittedPlayerId, displayName: submittedDisplayName },
            gameState.rulesetVersion === POINTS_V4_DAILY_RULESET_VERSION,
          ));
          return;
        }
        setHintBundle(response.hintBundle);
        if (result.kind === 'correct') {
          resolveTerminalResult(result, requireReveal(response.reveal), 'correct');
        } else if (result.kind === 'strikeout') {
          resolveTerminalResult(result, requireReveal(response.reveal), 'strikeout');
        }
      },
    });
  }

  async function handleGiveUp(): Promise<void> {
    await resolutionRequests.resolveAtBat({
      progressionToken,
      action: { giveUp: true },
      onSuccess: (response) => {
        if (response.result.kind === 'incorrect') return;
        competitiveAnchor.current = response.progressionToken;
        signedDelivery.capture(response);
        setProgressionToken(response.progressionToken);
        setHintBundle(response.hintBundle);
        resolveTerminalResult(response.result, requireReveal(response.reveal), 'give_up');
      },
    });
  }

  function resolveTerminalResult(
    result: Extract<DailyGuessResult, { kind: 'correct' | 'strikeout' }>,
    reveal: CanonicalRevealViewModel,
    resolution: DailyAtBatResolution,
  ): void {
    const wrongGuesses = resolution === 'give_up'
      ? atBatState.strikeCount
      : result.kind === 'strikeout'
        ? result.strikeCount
        : atBatState.strikeCount;
    setScorecardAnswers(answers => ({ ...answers, [activePitch.pitchNumber]: reveal.displayName }));
    setPendingAdvance(resolveDailyTerminalAtBat({
      gameState,
      pitch: {
        pitchNumber: activePitch.pitchNumber,
        player: { initials: activePitch.initials },
      },
      result,
      resolution,
      wrongGuesses,
      currentPitchIndex,
    }));
    setAtBatState(currentState => ({
      ...currentState,
      strikeCount: result.kind === 'strikeout' ? result.strikeCount : currentState.strikeCount,
      submittedResult: result,
      reveal,
    }));
  }
  function handleNextPitch(): void {
    if (pendingAdvance === null || requestPending) return;

    setGameState(currentGameState => ({
      ...currentGameState,
      status: pendingAdvance.points.completed || pendingAdvance.score.completed || pendingAdvance.nextPitchIndex >= puzzle.pitches.length
        ? 'completed'
        : 'in_progress',
      inning: pendingAdvance.inning,
      score: pendingAdvance.score,
      points: pendingAdvance.points,
      completedAtBats: pendingAdvance.completedAtBats,
      completedPitchLines: pendingAdvance.pitchLines,
      shareResult: null,
    }));
    setCurrentPitchIndex(pendingAdvance.nextPitchIndex);
    setPendingAdvance(null);
    setAtBatState(createInitialAtBatUiState());
    setRequestError(null);
  }
  function handleResetToday(): void {
    if (accountContext?.primaryContinuityEnabled || accountContext?.primaryCheckpoint) { window.location.reload(); return; }
    if (!gameplayPersistence.resetPersistedState()) return;
    completedComparison.invalidate();
    scorecardComparisons.invalidate();
    resolutionRequests.invalidate();
    savedGameRestoreController.invalidate();
    resetToInitialState();
    setBundlePending(false);
    setHasLoadedSavedState(true);
  }
  function resetToInitialState(): void {
    setGameState(createInitialDailyGameState(puzzle, rulesetVersion));
    setScorecardAnswers({});
    setCurrentPitchIndex(0);
    setAtBatState(createInitialAtBatUiState());
    setPendingAdvance(null);
    setProgressionToken(initialProgressionToken);
    setHintBundle(initialHintBundle);
    setRequestError(null);
  }
  async function restoreLoadedGame(loaded: LoadedSavedDailyGame | null, signal?: AbortSignal): Promise<void> {
    completedComparison.invalidate();
    scorecardComparisons.invalidate();
    resolutionRequests.invalidate();
    if (signedCompletion && accountContext?.accountId != null && (accountContext.primaryContinuityEnabled || accountContext.primaryCheckpoint)) {
      savedGameRestoreController.invalidate(); setHasLoadedSavedState(false);
      const resumed = await restorePrimaryAccountGameOnOwnership(accountContext,puzzle,loaded,signal,()=>window.location.reload());
      if (resumed) {
        applySavedGame(resumed.savedGame); setHintBundle(resumed.hintBundle);
        setBundlePending(false); setRequestError(null); setHasLoadedSavedState(true); return;
      }
    }
    savedGameRestoreController.restore({
      loaded,
      totalAtBats: puzzle.pitches.length,
      initialProgressionToken,
      initialHintBundle,
      onApplyInitialState: resetToInitialState,
      onApplySavedGame: applySavedGame,
      onLoaded: () => setHasLoadedSavedState(true),
      onHintBundleChange: setHintBundle,
      onPendingChange: setBundlePending,
      onErrorChange: setRequestError,
    });
  }
  function applySavedGame(savedGame: SavedDailyGame): void {
    setGameState(savedGame.gameState);
    setScorecardAnswers(savedGame.scorecardAnswers ?? {});
    setCurrentPitchIndex(savedGame.currentPitchIndex);
    setAtBatState(savedGame.atBatState);
    setPendingAdvance(savedGame.pendingAdvance);
    setProgressionToken(savedGame.progressionToken);
  }
  function handleRevealHint(): void {
    if (requestPending) return;
    try {
      const nextReveal = revealNextHintFromBundle(
        requireHintBundle(hintBundle),
        atBatState.revealCount,
      );
      if (competitive) saveCompetitiveHintSafely(puzzle.id, competitiveAnchor.current, nextReveal.revealedCount);
      setProgressionToken(nextReveal.progressionToken);
      setAtBatState(currentState => ({
        ...currentState,
        revealCount: nextReveal.revealedCount,
        revealedHints: [...currentState.revealedHints, nextReveal.hint],
        submittedResult: null,
      }));
      setRequestError(null);
    } catch {
      setRequestError('The next hint is unavailable. Try again or refresh to restore your saved progress.');
    }
  }
}
