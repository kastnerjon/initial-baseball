import 'server-only';
import { isCommunityEnabled } from './serverCommunity';
import { retirementReadsEnabled } from './serverCustomLineupRetirement';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseCustomLineupTitle } from '@initial-baseball/shared';

const TABLE = 'custom_nine_issued_challenges';
const PROJECTION = 'puzzle_id,display_title,issued_at';
const ID = /^custom-lineup-v2-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ACCOUNT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
export const MAX_CREATIONS_PAGE = 40;

export class CreatorCreationsReadError extends Error {
  constructor() {
    super('Creator creations unavailable.');
    this.name = 'CreatorCreationsReadError';
  }
}
export type CreatorCreationListItem = Readonly<{
  puzzleId: string;
  title: string;
  issuedAt: string;
}>;
export type CreatorCreationsPage = Readonly<{
  creations: readonly CreatorCreationListItem[];
  nextCursor: string | null;
}>;

/** A bounded, non-secret compound cursor. All reads still require a verified account. */
export function isValidCreatorCreationsCursor(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 128) return false;
  const parts = value.split('|');
  return parts.length === 2 && TIMESTAMP.test(parts[0] ?? '')
    && Number.isFinite(Date.parse(parts[0] ?? '')) && ID.test(parts[1] ?? '');
}

/** Bounded title substring; PostgREST treats "*" as a wildcard, so it is not accepted. */
export function isValidCreatorCreationsSearch(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 120 && Array.from(value).length <= 60
    && value.trim() === value && value.length > 0 && !/[\u0000-\u001f\u007f*]/u.test(value);
}
function readItem(value: unknown): CreatorCreationListItem {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CreatorCreationsReadError();
  }
  const row = value as Record<string, unknown>;
  if (typeof row.puzzle_id !== 'string' || !ID.test(row.puzzle_id)
    || typeof row.issued_at !== 'string' || !TIMESTAMP.test(row.issued_at)
    || !Number.isFinite(Date.parse(row.issued_at))) {
    throw new CreatorCreationsReadError();
  }
  const title = parseCustomLineupTitle(row.display_title);
  if (!title.ok) throw new CreatorCreationsReadError();
  return { puzzleId: row.puzzle_id, title: title.title, issuedAt: row.issued_at };
}

function ownedCreations(client: SupabaseClient, owner: string, retiredFiltered: boolean) {
  const source = retiredFiltered ? 'custom_lineup_creations_v1' : TABLE;
  return client.from(source).select(PROJECTION).eq('creator_account_id', owner).eq('schema_version', 2);
}

/** Bound optional reads even when the transport ignores cancellation. */
export async function boundedCreatorRead<T>(read: (signal: AbortSignal) => PromiseLike<T>, ms = 1200) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<'timeout'>(resolve => {
    timer = setTimeout(() => { resolve('timeout'); controller.abort(); }, ms);
  });
  try { return await Promise.race([read(controller.signal), deadline]); }
  finally { clearTimeout(timer); }
}

/** Only call with verified, active creations. A partial listing cannot prove link-only status. */
export async function listedCreations(client: SupabaseClient, ids: string[]) {
  if (!isCommunityEnabled() || !ids.length || ids.length > MAX_CREATIONS_PAGE) return;
  try {
    const result = await boundedCreatorRead(signal => client.from('community_current')
      .select('puzzle_id', { count: 'exact' }).in('puzzle_id', ids).eq('state', 'public').abortSignal(signal));
    if (result === 'timeout' || result.error || !Array.isArray(result.data) || result.data.length !== result.count) return;
    const listed = new Set<string>();
    for (const row of result.data) {
      if (!ids.includes(row?.puzzle_id) || listed.has(row.puzzle_id)) return;
      listed.add(row.puzzle_id);
    }
    return listed;
  } catch { return; }
}

/** Match the report's ownership and ruleset predicates without reading its roster. */
export async function verifiedCreationSummary(client: SupabaseClient, owner: string, puzzle: string) {
  if (!ACCOUNT.test(owner) || !ID.test(puzzle)) throw new CreatorCreationsReadError();
  const filtered = retirementReadsEnabled();
  let query = ownedCreations(client, owner, filtered).eq('puzzle_id', puzzle);
  if (!filtered) query = query.eq('ruleset_version', 'points-v4'); // Already enforced by the view.
  const result = await boundedCreatorRead(signal => query.abortSignal(signal).maybeSingle());
  if (result === 'timeout' || result.error) throw new CreatorCreationsReadError();
  if (result.data === null) return null;
  const { puzzleId, title, issuedAt } = readItem(result.data);
  if (puzzleId !== puzzle) throw new CreatorCreationsReadError();
  return { kind: 'summary', title, issuedAt };
}

/** Stable keyset paging, including equal issued_at timestamps, without offset drift.
 * Only projected public-safe metadata can cross the service-role read boundary.
 */
export async function listVerifiedCreatorCreations(
  client: SupabaseClient, verifiedAccountId: string, cursor: string | null = null, search: string | null = null,
): Promise<CreatorCreationsPage> {
  if (!ACCOUNT.test(verifiedAccountId)
    || (cursor !== null && !isValidCreatorCreationsCursor(cursor))
    || (search !== null && !isValidCreatorCreationsSearch(search))) {
    throw new CreatorCreationsReadError();
  }
  let result;
  try {
    let query = ownedCreations(client, verifiedAccountId, retirementReadsEnabled());
    if (search !== null) query = query.ilike('display_title', '%' + search.replace(/[\\%_]/g, match => '\\' + match) + '%');
    if (cursor !== null) {
      const [issuedAt, puzzleId] = cursor.split('|');
      // Cursor validation excludes PostgREST filter metacharacters.
      query = query.or('issued_at.lt.' + issuedAt
        + ',and(issued_at.eq.' + issuedAt + ',puzzle_id.gt.' + puzzleId + ')');
    }
    result = await query.order('issued_at', { ascending: false })
      .order('puzzle_id', { ascending: true }).limit(MAX_CREATIONS_PAGE + 1);
  } catch { throw new CreatorCreationsReadError(); }
  if (result.error || !Array.isArray(result.data)
    || result.data.length > MAX_CREATIONS_PAGE + 1) throw new CreatorCreationsReadError();

  const rows = result.data.map(readItem);
  const creations = rows.slice(0, MAX_CREATIONS_PAGE);
  const last = creations[creations.length - 1];
  return {
    creations,
    nextCursor: rows.length > MAX_CREATIONS_PAGE && last
      ? last.issuedAt + '|' + last.puzzleId : null,
  };
}
