import 'server-only';
import { deriveDailyNineCompletedComparison } from '@initial-baseball/daily';
import { optionalRead } from './archive/serverDiscoverMetrics';
import { isDailyNineComparisonReadApiEnabled } from './dailyNineComparisonHttp';
import { readCommunity } from './serverCommunity';
import type { RankedItem } from './serverDiscoverHighlights';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { readDiscoverCompletedSources } from './supabaseDailyNineComparisonRepository';

// The ranked reader has already admitted every identity. Keep counts optional,
// separate from ranking, and bounded even if a provider ignores cancellation.
export async function recentWithCounts(items: RankedItem[], parent: AbortSignal, budget = 900): Promise<RankedItem[]> {
  const counts = new Map<string, number>();
  const controller = new AbortController();
  const signal = AbortSignal.any([parent, controller.signal]);
  const timer = setTimeout(() => controller.abort(), budget);
  const community = async () => {
    if (!items.some(item => 'creator' in item)) return;
    const directory = await optionalRead(signal, () => readCommunity(signal));
    for (const row of directory?.items ?? []) counts.set(row.puzzleId, row.plays);
  };
  const official = items.filter(item => 'puzzleDate' in item);
  let offset = 0;
  const batch = async () => {
    while (!signal.aborted && offset < official.length) {
      const keys = official.slice(offset, offset + 31);
      offset += 31;
      const results = await optionalRead(signal, async () => {
        const sources = await readDiscoverCompletedSources(createServerSupabaseClient(), keys, signal);
        return sources.map((source, i) => {
          const { puzzleId, puzzleNumber, puzzleDate } = keys[i]!;
          return deriveDailyNineCompletedComparison({ puzzleId, puzzleNumber, puzzleDate, rulesetVersion: 'points-v4' }, source);
        });
      });
      if (!results) break;
      for (const row of results) counts.set(row.puzzleId, row.completedGameCount);
    }
  };
  try {
    const expired = new Promise<void>(resolve => {
      if (signal.aborted) resolve();
      else signal.addEventListener('abort', () => resolve(), { once: true });
    });
    const jobs = [community()];
    if (official.length && isDailyNineComparisonReadApiEnabled()) jobs.push(batch(), batch());
    await Promise.race([Promise.allSettled(jobs), expired]);
    return items.map(item => {
      const lifetimePlays = counts.get(item.puzzleId);
      return lifetimePlays === undefined ? item : { ...item, lifetimePlays };
    });
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
