import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isDailyNineComparisonReadApiEnabled } from './dailyNineComparisonReadFlag';
import { ACCOUNT_ID, ACCOUNT_RESULTS_PAGE_SIZE, EMPTY_ACCOUNT_GAME_STATS, decodeAccountGameResult,
  decodeAccountGameStats, decodeAccountGameResultsPage, isValidAccountResultsCursor, isAccountResultLineupId, resultRecord, resultNumber,
  decodeEraStats, type EraStats, type AccountGameResult, type AccountGameResultsPage, type AccountGameStats } from './accountGameResultsContract';
export { isValidAccountResultsCursor } from './accountGameResultsContract';
export type { AccountGameResult, AccountGameResultsPage } from './accountGameResultsContract';

function fail(): never { throw new Error('Account results unavailable.'); }
function decode(value: unknown, includeRank = false): { item: AccountGameResult; cursor: string; stats: AccountGameStats } {
  if (!resultRecord(value)) return fail();
  const r = value;
  const item = decodeAccountGameResult({
    resultKey: typeof r.result_source === 'string' && typeof r.result_id === 'string' ? r.result_source + ':' + r.result_id : null,
    lineupId: r.lineup_id, lineupTitle: r.lineup_title, lineupNumber: r.lineup_number, lineupDate: r.lineup_date,
    rulesetVersion: r.ruleset_version, recordedAt: r.recorded_at, points: resultNumber(r.points),
    maximumPoints: resultNumber(r.maximum_points), lineupLength: resultNumber(r.lineup_length),
    strikeouts: resultNumber(r.strikeouts), populationAdmitted: r.population_admitted,
    strikeLimit: resultNumber(r.strike_limit), atBats: r.terminal_facts,
    rank: includeRank ? r.rank : undefined,
  });
  const stats = decodeAccountGameStats({ games: resultNumber(r.history_games), points: resultNumber(r.history_points),
    maximumPoints: resultNumber(r.history_maximum_points), atBats: resultNumber(r.history_at_bats),
    strikeouts: resultNumber(r.history_strikeouts) });
  const cursor = [r.recorded_at, r.result_source, r.result_id].join('|');
  if (!item || !stats || !isValidAccountResultsCursor(cursor)) return fail();
  return { item, cursor, stats };
}

async function groupByDecade(groups: unknown): Promise<EraStats[]> {
  if (!Array.isArray(groups)) return fail();
  const eras = new Map<string, EraStats>();
  // Avoid loading the player catalog for lineups with issued decade clues.
  let lookup: typeof import('./canonicalDailyPlayerLookup').getCanonicalDailyPlayer | undefined;
  for (const group of groups) {
    if (!resultRecord(group)) return fail();
    let decade = group.decade;
    if (decade === null) {
      if (typeof group.playerId !== 'string') continue;
      lookup ??= (await import('./canonicalDailyPlayerLookup')).getCanonicalDailyPlayer;
      decade = lookup(group.playerId)?.mainDecade;
      if (!decade || decade === 'Unknown') continue;
    }
    const row = decodeEraStats({ ...group, decade });
    if (!row) return fail();
    const previous = eras.get(row.decade);
    if (previous) {
      previous.ab += row.ab;
      previous.points += row.points;
      previous.guessed += row.guessed;
    } else eras.set(row.decade, row);
  }
  return Array.from(eras.values());
}

async function decodePage(data: unknown, insights?: Record<string, unknown>): Promise<AccountGameResultsPage> {
  if (!Array.isArray(data) || data.length > ACCOUNT_RESULTS_PAGE_SIZE + 1) return fail();
  const rows = data.map(row => decode(row, !!insights));
  const page = rows.slice(0, ACCOUNT_RESULTS_PAGE_SIZE);
  const stats = rows[0]?.stats ?? EMPTY_ACCOUNT_GAME_STATS;
  if (rows.some(row => JSON.stringify(row.stats) !== JSON.stringify(stats))) return fail();
  const decoded = decodeAccountGameResultsPage({ results: page.map(row => row.item),
    stats: insights && rows.length ? { ...stats, insights: {
      avgPercentile: insights.avgPercentile, comparedGames: insights.comparedGames,
      eras: await groupByDecade(insights.groups),
    } } : stats,
    nextCursor: rows.length > ACCOUNT_RESULTS_PAGE_SIZE ? page[ACCOUNT_RESULTS_PAGE_SIZE - 1]!.cursor : null });
  if (!decoded) return fail();
  return decoded;
}

/** UUID is supplied exclusively by verified server Auth. No client owner selector. */
export async function listVerifiedAccountGameResults(
  db: Pick<SupabaseClient, 'rpc'>, verifiedAccountId: string, cursor: string | null,
): Promise<AccountGameResultsPage> {
  if (!ACCOUNT_ID.test(verifiedAccountId) || (cursor !== null && !isValidAccountResultsCursor(cursor))) return fail();
  const [at, source, id] = cursor === null ? [] : cursor.split('|');
  const args = { p_account_id: verifiedAccountId, p_before_at: at ?? null,
    p_before_source: source ?? null, p_before_result_id: id ?? null };
  try {
    const result = await db.rpc('read_account_game_insights_v1', { ...args,
      p_daily: isDailyNineComparisonReadApiEnabled(),
      p_custom: process.env.CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED === 'true',
    });
    if (!result.error && resultRecord(result.data)) return await decodePage(result.data.rows, result.data);
  } catch { /* Missing migration or invalid optional data must not hide verified history. */ }
  try {
    const result = await db.rpc('read_account_game_results_v1', args);
    if (result.error) return fail();
    return await decodePage(result.data);
  } catch { return fail(); }
}

/** Exact lineup open: prefer the eligible winner; otherwise latest verified
 * private result. The SQL path filters before aggregation, not a history scan.
 */
export async function readVerifiedAccountLineupResult(
  db: Pick<SupabaseClient, 'rpc'>, verifiedAccountId: string, lineupId: string,
): Promise<AccountGameResult | null> {
  if (!ACCOUNT_ID.test(verifiedAccountId) || !isAccountResultLineupId(lineupId)) return fail();
  try {
    const response = await db.rpc('read_account_game_results_v1', { p_account_id: verifiedAccountId,
      p_before_at: null, p_before_source: null, p_before_result_id: null, p_lineup_id: lineupId });
    if (response.error || !Array.isArray(response.data) || response.data.length > 1) return fail();
    if (response.data.length === 0) return null;
    const result = decode(response.data[0]).item;
    if (result.lineupId !== lineupId) return fail();
    return result;
  } catch { return fail(); }
}
