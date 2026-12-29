'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DailyNineComparisonApiKey } from '@initial-baseball/shared';
import { createBrowserDailyNineComparisonClient } from './dailyNineComparisonClient';
import { completedComparisonState, type DailyNineCompletedComparisonState } from './useDailyNineCompletedComparison';
import type { DailyNineScorecardComparisons } from './useDailyNineScorecardComparisons';

type Input = { key: DailyNineComparisonApiKey; ownPoints: number | null };
type Snapshot = { key: DailyNineComparisonApiKey; rows: DailyNineScorecardComparisons; completed: DailyNineCompletedComparisonState };

function allSlots(status: 'loading' | 'unavailable'): DailyNineScorecardComparisons {
  return Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i + 1, { status }]));
}

const pending = allSlots('loading');
const unavailable = allSlots('unavailable');

export function useDailyScorecardSnapshot(input: Input | null, combine = false) {
  const [client] = useState(createBrowserDailyNineComparisonClient);
  const [revision, reset] = useState(0);
  const invalidate = useCallback(() => reset(n => n + 1), []);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const { puzzleId, puzzleDate, puzzleNumber, rulesetVersion, excludedResultId } = input?.key ?? {};
  const finished = input !== null && input.ownPoints !== null;
  const points = combine ? input?.ownPoints ?? null : null;
  // Bind the response to the exact game, exclusion and phase, never a render's input object.
  const key = useMemo(() => {
    if (!puzzleId || !puzzleDate || puzzleNumber === undefined || !rulesetVersion) return null;
    return { puzzleId, puzzleDate, puzzleNumber, rulesetVersion,
      ...(excludedResultId === undefined ? {} : { excludedResultId }) };
  }, [puzzleId, puzzleDate, puzzleNumber, rulesetVersion, excludedResultId, finished, points, revision]);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const { signal } = controller;
    let retry: ReturnType<typeof setTimeout> | undefined;
    async function load(identity: DailyNineComparisonApiKey, retryable: boolean,
      completed: DailyNineCompletedComparisonState) {
      try {
        const pair = points !== null && retryable ? await client.readResults(identity, signal) : null;
        if (signal.aborted) return;
        if (pair && points !== null && pair.completed) {
          try {
            completed = completedComparisonState(pair.completed.comparison, points);
          } catch {
            // The percentile helper also checks histogram length and count.
            completed = { status: 'unavailable', ownPoints: points };
          }
        }
        const comparisons = pair ? pair.scorecard : await client.readScorecard(identity, signal);
        if (signal.aborted) return;
        if (!comparisons) throw new Error('Scorecard unavailable');
        const rows: DailyNineScorecardComparisons = {};
        for (const { pitchNumber, resolvedAtBatCount, averagePoints, scoreHistogram } of comparisons) {
          rows[pitchNumber] = {
            status: 'success', resolvedAtBatCount, averagePoints, rulesetVersion: identity.rulesetVersion,
            ...(scoreHistogram === undefined ? {} : { scoreHistogram }),
          };
        }
        setSnapshot({ key: identity, rows, completed });
      } catch {
        if (signal.aborted) return;
        // Only scorecards retried before batching. Retain any valid total through recovery.
        setSnapshot({ key: identity, rows: retryable ? pending : unavailable, completed });
        if (retryable) retry = setTimeout(() => void load(identity, false, completed), 1000);
      }
    }
    void load(key, true, points === null ? { status: 'idle' } : { status: 'unavailable', ownPoints: points });
    return () => {
      controller.abort();
      clearTimeout(retry);
    };
  }, [client, key, points]);

  const comparisons: DailyNineScorecardComparisons = !key ? {} : snapshot?.key === key ? snapshot.rows : pending;
  const completed: DailyNineCompletedComparisonState = !key || points === null ? { status: 'idle' }
    : snapshot?.key === key ? snapshot.completed : { status: 'loading', ownPoints: points };
  return { comparisons, completed, invalidate };
}
