'use client';
import { isSecondaryOfficialDailyEditionId } from './dailyGameplayPersistenceAuthority';
import { useDailyScorecardSnapshot } from './useDailyScorecardSnapshot';
import { isYourNineEnabled } from './dailyNineYourNineLayout';
import { useMemo } from 'react';
import type { DailyGameState, DailyPublicPuzzle, DailyGuessResult } from '@initial-baseball/shared';
import type { PendingAtBatAdvance } from './dailyAtBatResolution';
import { createDailyNineAtBatComparisonInput, createDailyNineAtBatComparisonState } from './dailyNineAtBatComparisonState';
import { createDailyNineCompletedComparisonInput, useDailyNineCompletedComparison } from './useDailyNineCompletedComparison';
import { useDailyNineScorecardComparisons } from './useDailyNineScorecardComparisons';

/** Keep all comparison readers and their exact self-exclusion identity together. */
export function useDailyGameComparisons({ puzzle, gameState, pendingAdvance, currentPitch,
  submittedResult, comparisonExcludedResultId, hasLoadedSavedState, editionPractice }: {
  puzzle: DailyPublicPuzzle;
  gameState: DailyGameState;
  pendingAdvance: PendingAtBatAdvance | null;
  currentPitch: DailyPublicPuzzle['pitches'][number] | null;
  submittedResult: DailyGuessResult | null;
  comparisonExcludedResultId: string | null;
  hasLoadedSavedState: boolean;
  editionPractice: boolean;
}) {
  const input = !hasLoadedSavedState || editionPractice ? null : createDailyNineCompletedComparisonInput({
    puzzle,
    rulesetVersion: gameState.rulesetVersion,
    points: gameState.points,
    terminalPoints: pendingAdvance?.points ?? null,
    excludedResultId: comparisonExcludedResultId,
  });
  const secondary = isSecondaryOfficialDailyEditionId(puzzle.id);
  const yourNine = isYourNineEnabled(gameState.rulesetVersion);
  const combine = !secondary && yourNine && input !== null && input.ownPoints !== null;
  const snapshot = useDailyScorecardSnapshot(secondary ? null : input, combine);
  // Legacy scoreboards need totals early. Secondary reads keep their own credential path.
  const separate = useDailyNineCompletedComparison(
    combine || (yourNine && input?.ownPoints === null) ? null : input,
  );
  const completedComparison = combine
    ? { state: snapshot.completed, invalidate: snapshot.invalidate }
    : separate;
  const requestedPitchNumbers = useMemo(
    () => puzzle.pitches.map(pitch => pitch.pitchNumber),
    [puzzle.pitches],
  );
  const completedPitchNumbers = useMemo(
    () => puzzle.pitches
      .slice(0, gameState.completedPitchLines.length)
      .map(pitch => pitch.pitchNumber),
    [gameState.completedPitchLines.length, puzzle.pitches],
  );
  const editionComparisons = useDailyNineScorecardComparisons({
    enabled: secondary && hasLoadedSavedState && !editionPractice,
    puzzle,
    rulesetVersion: gameState.rulesetVersion,
    requestedPitchNumbers,
    completedPitchNumbers,
    excludedResultId: comparisonExcludedResultId,
  });
  const scorecardComparisons = secondary ? editionComparisons : snapshot;
  const atBatComparisonInput = hasLoadedSavedState && !editionPractice
    ? createDailyNineAtBatComparisonInput({
        puzzle, rulesetVersion: gameState.rulesetVersion, pitch: currentPitch, result: submittedResult,
        currentPoints: gameState.points.points, terminalPoints: pendingAdvance?.points.points ?? null,
      })
    : null;
  const atBatComparisonState = createDailyNineAtBatComparisonState(
    atBatComparisonInput === null
      ? undefined
      : scorecardComparisons.comparisons[atBatComparisonInput.key.pitchNumber],
    atBatComparisonInput?.ownPoints ?? null,
  );
  return { completedComparison, scorecardComparisons, atBatComparisonState };
}
