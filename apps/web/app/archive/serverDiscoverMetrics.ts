import 'server-only';
import { createDailyNineComparisonService } from '@initial-baseball/daily';
import { createSupabaseDailyNineComparisonRepository } from '../supabaseDailyNineComparisonRepository';
import { createServerSupabaseClient } from '../serverSupabaseClient';
import type { UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';
import { getOfficialDailyEditionPlayMode } from '../serverOfficialDailyEditionChoice';
import { isDailyNineComparisonReadApiEnabled } from '../dailyNineComparisonHttp';
import type { ExactSavedProgressIdentity } from './browserArchiveSavedProgress';
import type { DiscoverMetrics, DiscoverMetricsPage } from './discoverTableModel';

/** Only already-admitted exact-ID rows, using existing completed-result aggregates.
 * Never send bucket distributions, result identifiers, clues or other player records.
 * Optional stats must not stop navigation if the database is unavailable. */
export async function readDiscoverMetrics(page: UnifiedArchivePage): Promise<DiscoverMetricsPage> {
  const entries = page.dates.flatMap(group => group.editions);
  let currentIdentity: ExactSavedProgressIdentity | undefined;
  const identities: ExactSavedProgressIdentity[] = [];
  const current = entries.find(e => e.kind === 'current-primary');
  if (current) {
    try {
      // Read the same public puzzle identity as Today without issuing a game token.
      const { dailyRuntime } = await import('../serverCanonicalRuntime');
      const puzzle = await dailyRuntime.getPublicPuzzle(current.puzzleDate);
      if (puzzle.puzzleDate === current.puzzleDate && puzzle.puzzleNumber === current.puzzleNumber) {
        currentIdentity = { puzzleId: puzzle.id, puzzleDate: puzzle.puzzleDate, puzzleNumber: puzzle.puzzleNumber };
        identities.push(currentIdentity);
      }
    } catch { /* navigation still works without optional identity */ }
  }
  for (const entry of entries) {
    if (entry.kind === 'sealed-primary' || (entry.kind === 'official-secondary' && getOfficialDailyEditionPlayMode(entry) === 'ranked')) {
      identities.push({ puzzleId: entry.puzzleId, puzzleDate: entry.puzzleDate, puzzleNumber: entry.puzzleNumber });
    }
  }
  const byPuzzleId: Record<string, DiscoverMetrics> = Object.create(null);
  const output = () => ({ ...(currentIdentity ? { currentIdentity } : {}), byPuzzleId: { ...byPuzzleId } });
  if (!identities.length || !isDailyNineComparisonReadApiEnabled()) return output();
  try {
    const service = createDailyNineComparisonService(createSupabaseDailyNineComparisonRepository(createServerSupabaseClient()));
    let next = 0, expired = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<void>(resolve => { timer = setTimeout(() => { expired = true; resolve(); }, 2500); });
    try {
      await Promise.race([deadline, Promise.all(Array.from({ length: Math.min(6, identities.length) }, async () => {
        while (!expired && next < identities.length) {
          const id = identities[next++]!;
          try {
            const result = await service.getCompletedGames({ ...id, rulesetVersion: 'points-v4' });
            if (!expired) byPuzzleId[id.puzzleId] = { plays: result.completedGameCount, average: result.averageTotalPoints };
          } catch { /* N/A, not a fabricated zero */ }
        }
      }))]);
    } finally { expired = true; if (timer !== undefined) clearTimeout(timer); }
  } catch { /* unavailable aggregate service */ }
  return output();
}
