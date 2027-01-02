'use client';
import React, { type JSX } from 'react';
import { applyDailyOutcomeForRuleset, formatDailyShareText, normalizeDailyTerminalAtBat } from '@initial-baseball/engine';
import type { DailyPublicPuzzle, DailyGameState } from '@initial-baseball/shared';
import type { AccountGameResult, AccountCompletedDetails } from '../accountGameResultsContract';
import { createInitialDailyGameState } from '../dailyClientState';
import { createCompletedDailyShareResult } from '../dailyCompletedShareResult';
import { officialShareHeading } from '../officialLineupDisplay';
import { createDailyScorecardPoints } from '../dailyScorecard';
import { useDailyGameComparisons } from '../useDailyGameComparisons';
import { GameCompleteView } from './GameCompleteView';
import { DailyGameplayHeader, type DailyGameplayHeaderContent } from './DailyGameplayHeader';
import { DailyBannerHelp } from './DailyBannerHelp';

export function restoreAccountDailyDisplay(puzzle: DailyPublicPuzzle, result: AccountGameResult): DailyGameState | null {
  if (puzzle.id !== result.lineupId || puzzle.puzzleDate !== result.lineupDate
    || puzzle.puzzleNumber !== result.lineupNumber || result.lineupLength !== puzzle.pitches.length
    || result.strikeLimit !== 3 || result.atBats.length !== puzzle.pitches.length) return null;
  const rulesetVersion = result.rulesetVersion;
  let state = createInitialDailyGameState(puzzle, rulesetVersion);
  for (const [index, candidate] of result.atBats.entries()) {
    const normalized = normalizeDailyTerminalAtBat(candidate, puzzle.pitches[index]);
    if (!normalized.ok) return null;
    const fact = normalized.atBat;
    const next = applyDailyOutcomeForRuleset({ ...state, ...fact, totalAtBats: puzzle.pitches.length, rulesetVersion });
    state = { ...state, ...next, completedAtBats: [...state.completedAtBats, fact],
      completedPitchLines: [...state.completedPitchLines, { initials: fact.initials, outcome: fact.outcome }] };
  }
  if (state.points.points !== result.points || state.score.strikeouts !== result.strikeouts
    || !state.points.completed) return null;
  return { ...state, status: 'completed' };
}

type Props = { puzzle: DailyPublicPuzzle; result: AccountGameResult; details: AccountCompletedDetails | undefined;
  accountId: string | null; header?: DailyGameplayHeaderContent | undefined; archivePath?: string | undefined };
export function AccountCompletedDailyGame(props: Props): JSX.Element {
  const state = restoreAccountDailyDisplay(props.puzzle, props.result);
  return state ? <Completed {...props} state={state} /> : <div className="game-shell">
    <p role="status">Your result is saved, but the original scorecard is unavailable.</p><a href="/results">My Results &amp; Stats</a>
  </div>;
}
function Completed({ puzzle, result, details, accountId, header, archivePath, state }: Props & { state: DailyGameState }): JSX.Element {
  // Read-only: no gameplay hook, save, token mint, progression or result submission.
  const comparisons = useDailyGameComparisons({ puzzle, gameState: state, pendingAdvance: null,
    currentPitch: null, submittedResult: null, comparisonExcludedResultId: result.resultKey.slice('primary_signed:'.length),
    hasLoadedSavedState: true, editionPractice: !result.populationAdmitted });
  const share = createCompletedDailyShareResult(state, true, archivePath);
  if (!share) return <p role="status">Your result is saved. Scorecard unavailable.</p>;
  const answers = Object.fromEntries((details?.resolvedNames ?? []).map((name, index) => [index + 1, name]));
  return <>
    {header && <DailyGameplayHeader {...header} hideHelp />}
    {details?.resolvedNames == null && <p role="status">Player reveals are temporarily unavailable.</p>}
    <GameCompleteView shareResult={share} shareText={formatDailyShareText(share, officialShareHeading(puzzle, 'primary'))}
      scorecardAnswers={answers} atBatPoints={createDailyScorecardPoints(state.completedAtBats, state.rulesetVersion)}
      comparison={comparisons.completedComparison.state} atBatComparisons={comparisons.scorecardComparisons.comparisons}
      deliveryStatus={result.populationAdmitted ? 'saved' : 'private'}
      leaderboard={{ puzzle, signedPrimary: true, deliveryStatus: result.populationAdmitted ? 'saved' : 'private', expectedAccountId: accountId }} />
    {header && <DailyBannerHelp>{header.howTo}</DailyBannerHelp>}
  </>;
}
