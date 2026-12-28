'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DailyNineComparisonApiKey } from '@initial-baseball/shared';
import { createBrowserDailyNineComparisonClient } from './dailyNineComparisonClient';
import type { DailyNineScorecardComparisons } from './useDailyNineScorecardComparisons';

type Input = { key: DailyNineComparisonApiKey; ownPoints: number | null };
type Snapshot = { key: DailyNineComparisonApiKey; rows: DailyNineScorecardComparisons };

function allSlots(status: 'loading' | 'unavailable'): DailyNineScorecardComparisons {
  return Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i + 1, { status }]));
}

const pending = allSlots('loading');
const unavailable = allSlots('unavailable');

export function useDailyScorecardSnapshot(input: Input | null) {
  const [client] = useState(createBrowserDailyNineComparisonClient);
  const [revision, reset] = useState(0);
  const invalidate = useCallback(() => reset(n => n + 1), []);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const { puzzleId, puzzleDate, puzzleNumber, rulesetVersion, excludedResultId } = input?.key ?? {};
  const finished = input !== null && input.ownPoints !== null;
  // Bind the response to the exact game, exclusion and phase, never a render's input object.
  const key = useMemo(() => {
    if (!puzzleId || !puzzleDate || puzzleNumber === undefined || !rulesetVersion) return null;
    return { puzzleId, puzzleDate, puzzleNumber, rulesetVersion,
      ...(excludedResultId === undefined ? {} : { excludedResultId }) };
  }, [puzzleId, puzzleDate, puzzleNumber, rulesetVersion, excludedResultId, finished, revision]);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const { signal } = controller;
    let retry: ReturnType<typeof setTimeout> | undefined;
    async function load(identity: DailyNineComparisonApiKey, retryable: boolean) {
      try {
        const comparisons = await client.readScorecard(identity, signal);
        if (signal.aborted) return;
        const rows: DailyNineScorecardComparisons = {};
        for (const { pitchNumber, resolvedAtBatCount, averagePoints, scoreHistogram } of comparisons) {
          rows[pitchNumber] = {
            status: 'success', resolvedAtBatCount, averagePoints, rulesetVersion: identity.rulesetVersion,
            ...(scoreHistogram === undefined ? {} : { scoreHistogram }),
          };
        }
        setSnapshot({ key: identity, rows });
      } catch {
        if (signal.aborted) return;
        if (retryable) retry = setTimeout(() => void load(identity, false), 1000);
        else setSnapshot({ key: identity, rows: unavailable });
      }
    }
    void load(key, true);
    return () => {
      controller.abort();
      clearTimeout(retry);
    };
  }, [client, key]);

  const comparisons: DailyNineScorecardComparisons = !key ? {} : snapshot?.key === key ? snapshot.rows : pending;
  return { comparisons, invalidate };
}
