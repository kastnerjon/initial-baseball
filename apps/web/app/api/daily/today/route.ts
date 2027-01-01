import { deriveDailyNineCompletedComparison } from '@initial-baseball/daily';
import { discoverDifficulty } from '../../../archive/discoverTableModel';
import { isDailyNineComparisonReadApiEnabled } from '../../../dailyNineComparisonReadFlag';
import { requiredPreparedPrimaryStart } from '../../../forwardPrimaryPolicy';
import { getPacificDailyDateString } from '../../../getPacificDailyDateString';
import { primaryLineupTitle } from '../../../officialLineupDisplay';
import { isAuthoritativeOriginalPrimaryReadEnabled } from '../../../originalPrimaryReadAvailability';
import { readCurrentFrozenPrimaryIdentity } from '../../../serverAuthoritativeOriginalPrimary';
import { isCommunityEnabled } from '../../../serverCommunity';
import { isOfficialDailyArchiveVisible } from '../../../serverOfficialDailyArchiveSection';
import { getOfficialDailyEditionPlayMode, isOfficialDailyEditionChooserVisible,
  readCurrentOfficialDailyEditionChoice } from '../../../serverOfficialDailyEditionChoice';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
import { readDiscoverCompletedSources } from '../../../supabaseDailyNineComparisonRepository';

export const dynamic = 'force-dynamic';
type Client = ReturnType<typeof createServerSupabaseClient>;
type Row = { puzzleId: string; puzzleDate: string; puzzleNumber: number; title: string;
  kind: 'primary' | 'ranked' | 'practice'; difficulty: string };

async function named(db: Client, now: Date, date: string, signal: AbortSignal) {
  const rows: Row[] = [];
  let cursor: number | null = null;
  // No truncated counts. Follow publication order and fail closed on overflow.
  for (let i = 0; i < 5; i++) {
    const page = await readCurrentOfficialDailyEditionChoice(
      cursor === null ? {} : { afterEdition: String(cursor), cursorDate: date },
      { now, createClient: () => db, signal });
    if (!page || page.puzzleDate !== date) throw new Error();
    for (const edition of page.editions) {
      const { puzzleId, puzzleDate, puzzleNumber, title } = edition;
      if (puzzleDate !== date) throw new Error();
      const kind = getOfficialDailyEditionPlayMode(edition);
      if (kind !== 'unavailable') rows.push({ puzzleId, puzzleDate, puzzleNumber, title, kind, difficulty: 'Unrated' });
    }
    cursor = page.nextCursor;
    if (cursor === null) return rows;
  }
  throw new Error();
}

async function difficulty(db: Client, rows: Row[], signal: AbortSignal) {
  if (!isDailyNineComparisonReadApiEnabled()) return;
  const eligible = rows.filter(row => row.kind !== 'practice');
  const limit = AbortSignal.any([signal, AbortSignal.timeout(800)]);
  for (let i = 0; i < eligible.length && !limit.aborted; i += 31) {
    const batch = eligible.slice(i, i + 31);
    const sources = await readDiscoverCompletedSources(db, batch, limit);
    if (limit.aborted) return;
    batch.forEach((row, index) => {
      const { puzzleId, puzzleDate, puzzleNumber } = row;
      const result = deriveDailyNineCompletedComparison(
        { puzzleId, puzzleDate, puzzleNumber, rulesetVersion: 'points-v4' }, sources[index]!);
      row.difficulty = discoverDifficulty(result.averageTotalPoints) ?? 'Unrated';
    });
  }
}

/** No caller-supplied identities, account data, issuance or game starts. */
export async function GET(request: Request): Promise<Response> {
  const headers = { 'Cache-Control': 'no-store' };
  const fail = (status: number) => Response.json({ error: 'unavailable' }, { status, headers });
  try {
    if (new URL(request.url).search) return fail(400);
    if (!isOfficialDailyArchiveVisible() || !isCommunityEnabled() || !isOfficialDailyEditionChooserVisible()
      || !isAuthoritativeOriginalPrimaryReadEnabled()) return fail(404);
    const now = new Date();
    const date = getPacificDailyDateString(now);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(3500)]);
    const db = createServerSupabaseClient();
    const [primary, rows] = await Promise.all([
      readCurrentFrozenPrimaryIdentity(db, date, signal), named(db, now, date, signal),
    ]);
    if (primary) {
      const { puzzleId, puzzleDate, puzzleNumber } = primary;
      if (puzzleDate !== date) return fail(503);
      rows.unshift({ puzzleId, puzzleDate, puzzleNumber, title: primaryLineupTitle(date), kind: 'primary', difficulty: 'Unrated' });
    } else {
      // Before the prepared era a missing receipt can still mean first-play issuance.
      const cutoff = requiredPreparedPrimaryStart();
      if (!cutoff || date < cutoff) return fail(503);
    }
    if (signal.aborted || new Set(rows.map(row => row.puzzleId)).size !== rows.length) return fail(503);
    // The remaining deadline bounds the optional ratings, not the availability
    // of an already verified catalog. Cancellation and a new day still win.
    await difficulty(db, rows, signal).catch(() => { /* Optional aggregate only. */ });
    if (request.signal.aborted || date !== getPacificDailyDateString()) return fail(503);
    return Response.json({ date, rows }, { headers });
  } catch { return fail(503); }
}
