'use client';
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
  const completedComparison = useDailyNineCompletedComparison(!hasLoadedSavedState || editionPractice ? null : createDailyNineCompletedComparisonInput({
    puzzle,
    rulesetVersion: gameState.rulesetVersion,
    points: gameState.points,
    terminalPoints: pendingAdvance?.points ?? null,
    excludedResultId: comparisonExcludedResultId,
  }));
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
  const scorecardComparisons = useDailyNineScorecardComparisons({
    enabled: hasLoadedSavedState && !editionPractice,
    puzzle,
    rulesetVersion: gameState.rulesetVersion,
    requestedPitchNumbers,
    completedPitchNumbers,
    excludedResultId: comparisonExcludedResultId,
  });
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
