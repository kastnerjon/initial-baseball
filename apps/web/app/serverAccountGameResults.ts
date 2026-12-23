import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

const ACCOUNT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ATTEMPT = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const MAX_PAGE = 50;
type ResultSource = 'primary_signed' | 'custom_v2';

/** Storage namespace is not a product/game mode. Only adapters know provenance. */
export type AccountGameResult = Readonly<{
  resultKey: string;
  lineupId: string;
  lineupDate: string | null;
  rulesetVersion: 'points-v4';
  recordedAt: string;
  points: number;
  maximumPoints: number;
  lineupLength: number;
  strikeouts: number;
  populationAdmitted: boolean;
}>;
export type AccountGameResultsPage = Readonly<{
  results: readonly AccountGameResult[];
  nextCursor: string | null;
}>;

function validId(source: unknown, id: unknown): source is ResultSource {
  return typeof id === 'string' && (source === 'custom_v2' ? ATTEMPT.test(id)
    : source === 'primary_signed' && id.startsWith('primary-signed-') && ATTEMPT.test(id.slice(15)));
}
function validTimestamp(value: unknown): value is string {
  return typeof value === 'string' && TIMESTAMP.test(value) && Number.isFinite(Date.parse(value));
}
function validDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value + 'T00:00:00Z'))
    && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
}
export function isValidAccountResultsCursor(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 150) return false;
  const parts = value.split('|');
  return parts.length === 3 && validTimestamp(parts[0]) && validId(parts[1], parts[2]);
}
function fail(): never { throw new Error('Account results unavailable.'); }
function numeric(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value)) return Number(value);
  return Number.NaN;
}
function decode(value: unknown): { item: AccountGameResult; cursor: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail();
  const r = value as Record<string, unknown>;
  const source = r.result_source, id = r.result_id, date = r.lineup_date;
  const lineupId = r.lineup_id, recordedAt = r.recorded_at;
  const points = numeric(r.points), maximumPoints = numeric(r.maximum_points);
  const lineupLength = numeric(r.lineup_length), strikeouts = numeric(r.strikeouts);
  if (!validId(source, id) || typeof id !== 'string' || !validTimestamp(recordedAt)
    || typeof lineupId !== 'string' || r.ruleset_version !== 'points-v4'
    || typeof r.population_admitted !== 'boolean'
    || !Number.isInteger(lineupLength) || lineupLength < 1 || lineupLength > 10
    || maximumPoints !== 4 * lineupLength || !Number.isSafeInteger(points * 2)
    || points < 0 || points > maximumPoints || !Number.isInteger(strikeouts)
    || strikeouts < 0 || strikeouts > lineupLength) return fail();
  if (source === 'primary_signed') {
    if (!validDate(date) || lineupLength !== 9
      || !new RegExp('^daily-' + date + '-editorial-[a-f0-9]{8}$').test(lineupId)) return fail();
  } else if (date !== null || !lineupId.startsWith('custom-lineup-v2-')
    || !ATTEMPT.test(lineupId.slice(17)) || !r.population_admitted) return fail();
  return {
    item: { resultKey: source + ':' + id, lineupId, lineupDate: date as string | null,
      rulesetVersion: 'points-v4', recordedAt, points, maximumPoints, lineupLength, strikeouts,
      populationAdmitted: r.population_admitted },
    cursor: recordedAt + '|' + source + '|' + id,
  };
}

/** UUID is supplied exclusively by verified server Auth. No client owner selector. */
export async function listVerifiedAccountGameResults(
  db: Pick<SupabaseClient, 'rpc'>, verifiedAccountId: string, cursor: string | null,
): Promise<AccountGameResultsPage> {
  if (!ACCOUNT.test(verifiedAccountId) || (cursor !== null && !isValidAccountResultsCursor(cursor))) return fail();
  const [at, source, id] = cursor === null ? [] : cursor.split('|');
  let result;
  try {
    result = await db.rpc('read_account_game_results_v1', {
      p_account_id: verifiedAccountId, p_before_at: at ?? null,
      p_before_source: source ?? null, p_before_result_id: id ?? null,
    });
  } catch { return fail(); }
  if (result.error || !Array.isArray(result.data) || result.data.length > MAX_PAGE + 1) return fail();
  const rows = result.data.map(decode);
  const page = rows.slice(0, MAX_PAGE);
  return { results: page.map(row => row.item),
    nextCursor: rows.length > MAX_PAGE ? page[MAX_PAGE - 1]!.cursor : null };
}
