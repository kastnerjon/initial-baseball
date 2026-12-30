import 'server-only';
import { listPrivateLegacyPrimaryDailyPublications } from './serverLegacyPrimaryDailyArchiveCatalog';
import { isOriginalPrimaryArchiveReplayVisible } from './serverOfficialDailyArchiveSection';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { originalPrimaryReplayPath } from './originalPrimaryReplayIdentity';

/** Optional, bounded metadata lookup only on a confirmed gap. The replay
 * route still admits the exact frozen puzzle under its own identity. */
export async function latestDailyReplay(day: string) {
  if (!isOriginalPrimaryArchiveReplayVisible()) return null;
  try {
    const { publications } = await listPrivateLegacyPrimaryDailyPublications(
      createServerSupabaseClient(), { pageSize: 1 }, new Date(), true,
      { order: 'newest' }, AbortSignal.timeout(2500),
    );
    const last = publications[0];
    if (!last?.sealedPrimaryPuzzleId || last.puzzleDate >= day) return null;
    return { date: last.puzzleDate, path: originalPrimaryReplayPath(last.puzzleDate, last.sealedPrimaryPuzzleId) };
  } catch {
    return null;
  }
}
