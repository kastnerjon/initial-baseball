'use client';

import { useEffect, useState } from 'react';
import { POINTS_V4_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import { getDailyNineInclusiveFinishPercentile } from '@initial-baseball/daily/comparison';
import type { BrowserCompletedGame } from '../browserCompletedGameHistory';
import { createBrowserDailyNineComparisonClient, type DailyNineCompletedComparisonRequestKey } from '../dailyNineComparisonClient';
import { isSecondaryOfficialDailyEditionId } from '../dailyGameplayPersistenceAuthority';
import { formatDailyNinePercentileOrdinal } from '../formatDailyNinePercentileOrdinal';

type Client = Pick<ReturnType<typeof createBrowserDailyNineComparisonClient>, 'readCompleted'>;
export const RESULTS_PAGE_SIZE = 15;
const MAX_CONCURRENT_READS = 3;

export function resultComparisonKey(game: BrowserCompletedGame): DailyNineCompletedComparisonRequestKey | null {
  if (game.mode === 'Custom' || game.puzzleNumber === null || game.rulesetVersion !== POINTS_V4_DAILY_RULESET_VERSION || game.totalAtBats !== 9
    || game.maximum !== 36 || game.submissionStatus !== 'submitted') return null;
  const secondary = isSecondaryOfficialDailyEditionId(game.puzzleId);
  if (!secondary && game.comparisonResultId === undefined) return null;
  return {
    kind: 'completed', puzzleId: game.puzzleId, puzzleDate: game.puzzleDate,
    puzzleNumber: game.puzzleNumber, rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION,
    ...(secondary || game.comparisonResultId === undefined ? {} : { excludedResultId: game.comparisonResultId }),
  };
}

/** Existing exact-cohort read only. Local history supplies the displayed score, not admission. */
export async function loadResultPercentile(game: BrowserCompletedGame, client: Client, signal: AbortSignal): Promise<string | null> {
  const key = resultComparisonKey(game);
  if (key === null || signal.aborted) return null;
  try {
    const { comparison } = await client.readCompleted(key, signal);
    if (signal.aborted || comparison.averageTotalPoints === null) return null;
    const percentile = getDailyNineInclusiveFinishPercentile(comparison, game.score);
    return percentile === null ? null : formatDailyNinePercentileOrdinal(Math.round(percentile * 100));
  } catch { return null; }
}

/** A bounded queue for the visible page; abort on navigation/unmount. */
export async function readResultPercentiles(
  games: readonly BrowserCompletedGame[], client: Client, signal: AbortSignal,
  onResult: (key: string, percentile: string | null) => void,
  cache?: WeakMap<BrowserCompletedGame, string | null>,
): Promise<void> {
  let cursor = 0;
  async function worker() {
    while (!signal.aborted && cursor < games.length) {
      const game = games[cursor++]!;
      // Reuse comparisons when filtering the same in-memory history. A fresh
      // storage read produces new game objects, even for a corrected result.
      const cached = cache?.get(game);
      const percentile = cached === undefined ? await loadResultPercentile(game, client, signal) : cached;
      if (!signal.aborted) {
        cache?.set(game, percentile);
        onResult(game.key, percentile);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENT_READS, games.length) }, worker));
}

export function useResultPercentiles(games: readonly BrowserCompletedGame[],
  cache?: WeakMap<BrowserCompletedGame, string | null>) {
  const [snapshot, setSnapshot] = useState<{ games: readonly BrowserCompletedGame[]; values: Map<string, string | null> } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const client = createBrowserDailyNineComparisonClient();
    setSnapshot({ games, values: new Map() });
    void readResultPercentiles(games, client, controller.signal, (key, value) => {
      setSnapshot(previous => {
        if (previous?.games !== games) return previous;
        return { games, values: new Map(previous.values).set(key, value) };
      });
    }, cache);
    return () => controller.abort();
  }, [games, cache]);
  return snapshot?.games === games ? snapshot.values : undefined;
}
