'use client';

import { useAccountLineupContext } from '../components/AccountLineupGate';
import { useEffect, useState } from 'react';
import { readCustomActiveComparison } from '../customCompetitiveBrowserTransport';
import { createCustomPeerPresentation } from '../customCompetitivePresentation';
import type { CustomActiveComparison } from '../customCompetitiveSnapshot';
import type { DailyNineCompletedComparisonState } from '../useDailyNineCompletedComparison';
import type { DailyNineScorecardComparisons } from '../useDailyNineScorecardComparisons';

type ActivePresentation = ReturnType<typeof createCustomPeerPresentation>;
type ActiveRead = { identity: string; status: 'unavailable' }
  | { identity: string; status: 'success'; presentation: ActivePresentation; snapshot: CustomActiveComparison };

export function useCustomActiveComparison(puzzleId: string, atBatCount: number | null): {
  status: 'loading' | 'unavailable' | 'success';
  comparisons: DailyNineScorecardComparisons;
  gameAverage: DailyNineCompletedComparisonState;
  snapshot?: CustomActiveComparison;
} {
  const expectedAccount = useAccountLineupContext()?.accountId;
  const identity = atBatCount === null ? null : puzzleId + ':' + atBatCount;
  const [read, setRead] = useState<ActiveRead | null>(null);
  useEffect(() => {
    if (identity === null) {
      setRead(null);
      return;
    }
    const controller = new AbortController();
    void readCustomActiveComparison(puzzleId, controller.signal, undefined, expectedAccount).then(snapshot => {
      if (snapshot.atBatCount !== atBatCount) throw new Error('Custom comparison mismatch.');
      const presentation = createCustomPeerPresentation(snapshot);
      if (!controller.signal.aborted) setRead({ identity, status: 'success', presentation, snapshot });
    }).catch(() => {
      if (!controller.signal.aborted) setRead({ identity, status: 'unavailable' });
    });
    return () => controller.abort();
  }, [puzzleId, atBatCount, identity, expectedAccount]);

  if (read?.identity === identity && read.status === 'success') {
    const { total, comparisons } = read.presentation;
    return {
      status: 'success',
      comparisons,
      snapshot: read.snapshot,
      gameAverage: {
        status: 'success', ownPoints: 0, rulesetVersion: 'points-v4',
        completedGameCount: total.completedGameCount, scoreHistogram: total.scoreHistogram,
        averageTotalPoints: total.averageTotalPoints, strictLowerFinishRate: null,
        inclusiveFinishPercentile: null,
      },
    };
  }
  const status = read?.identity === identity && read.status === 'unavailable' ? 'unavailable' : 'loading';
  return { status, comparisons: {}, gameAverage: { status, ownPoints: 0 } };
}
