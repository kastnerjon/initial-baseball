import { validPrimaryPreparationDate } from './primaryPreparationDate';
import 'server-only';
import { getDailyPuzzleNumber, validateIssuedDailyCalendarDate } from '@initial-baseball/daily';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isOriginalPrimaryPuzzleId } from './originalPrimaryReplayIdentity';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { validIssuanceDate } from './serverOriginalPrimaryStore';
import { requiredPrimaryStart, requiredPreparedPrimaryStart } from './forwardPrimaryPolicy';
import { OFFICIAL_DISCOVER_START, type DiscoverFilter } from './officialDiscoverQuery';

// Server metadata only. Never select player selections, clues or actor information.
const FIELDS = 'id,puzzle_date,puzzle_number,version,lineup_contract_version,status,published_at';
// A many-to-one FK to the explicitly marked receipt, never a date-only join.
const SEALED_FIELDS = FIELDS + ',revision,sealed_snapshot_date,receipt:original_primary_snapshots!daily_editorial_puzzles_sealed_snapshot_date_fkey(puzzle_date,puzzle_id,puzzle_number,ruleset_version,editorial_revision,issued_at)';
// PostgREST scalar JSON projections only: no roster or clue payload enters catalog.
const PREPARED_FIELDS = ',prepared_id:prepared_snapshot->>puzzleId,prepared_date:prepared_snapshot->>puzzleDate'
  + ',prepared_number:prepared_snapshot->>puzzleNumber,prepared_revision:prepared_snapshot->>editorialRevision'
  + ',prepared_schema:prepared_snapshot->>schemaVersion,prepared_ruleset:prepared_snapshot->>rulesetVersion'
  + ',prepared_at:prepared_snapshot->>preparedAt';
const MAX_SIZE = 100;
const DEFAULT_SIZE = 30;

export type LegacyPrimaryPublication = Readonly<{
  editorialRecordId: string;
  puzzleDate: string;
  puzzleNumber: number;
  publishedAt: string;
}>;
export type LegacyPrimaryPublicationPage = Readonly<{
  publications: readonly LegacyPrimaryPublication[];
  nextCursor: string | null;
}>;
export type PrimaryArchivePublication = Readonly<Omit<LegacyPrimaryPublication, 'publishedAt'> & {
  publishedAt: string | null;
  sealedPrimaryPuzzleId?: string;
}>;
export type PrimaryArchivePublicationPage = Readonly<{
  publications: readonly PrimaryArchivePublication[];
  nextCursor: string | null;
}>;
export class LegacyPrimaryArchiveError extends Error {
  constructor(readonly kind: 'invalid' | 'unavailable') {
    super('Historical primary Daily metadata is unavailable.');
    this.name = 'LegacyPrimaryArchiveError';
  }
}
type Query = Readonly<{ afterDate?: string; pageSize?: number }>;

function parseInput(input: Query, today: string, discover?: DiscoverFilter): { afterDate?: string; pageSize: number } {
  if (input === null || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => key !== 'afterDate' && key !== 'pageSize')) {
    throw new LegacyPrimaryArchiveError('invalid');
  }
  const pageSize = input.pageSize ?? DEFAULT_SIZE;
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > MAX_SIZE) {
    throw new LegacyPrimaryArchiveError('invalid');
  }
  if (input.afterDate !== undefined) {
    try { validateIssuedDailyCalendarDate(input.afterDate); }
    catch { throw new LegacyPrimaryArchiveError('invalid'); }
    if (discover ? input.afterDate > today : input.afterDate >= today) throw new LegacyPrimaryArchiveError('invalid');
  }
  return { pageSize, ...(input.afterDate === undefined ? {} : { afterDate: input.afterDate }) };
}

function parseRow(value: unknown, today: string, now: Date, includeSealed: boolean,
  preparedFrom: string | null): PrimaryArchivePublication {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new LegacyPrimaryArchiveError('unavailable');
  }
  const row = value as Record<string, unknown>;
  if (typeof row.puzzle_date !== 'string' || row.puzzle_date >= today) {
    throw new LegacyPrimaryArchiveError('unavailable');
  }
  try { validateIssuedDailyCalendarDate(row.puzzle_date); }
  catch { throw new LegacyPrimaryArchiveError('unavailable'); }
  const date = row.puzzle_date;
  const publishedAt = row.published_at;
  const marked = includeSealed && row.sealed_snapshot_date === date;
  const prepared = preparedFrom !== null && date >= preparedFrom;
  const scheduled = (marked || prepared) && row.status === 'scheduled';
  if (prepared ? marked || row.status !== 'scheduled' || row.receipt !== null
    : row.prepared_id != null) throw new LegacyPrimaryArchiveError('unavailable');
  if (row.id !== 'daily-' + date + '-v1' || row.version !== 1
    || row.lineup_contract_version !== 1 || (!scheduled && row.status !== 'published')
    || !Number.isSafeInteger(row.puzzle_number)
    || row.puzzle_number !== getDailyPuzzleNumber(date)
    || (includeSealed && !marked && (row.sealed_snapshot_date !== null || row.receipt !== null))
    || (scheduled ? publishedAt !== null : typeof publishedAt !== 'string' || publishedAt.length > 64
      || !/(?:Z|[+-][0-9]{2}(?::?[0-9]{2})?)$/i.test(publishedAt))) {
    throw new LegacyPrimaryArchiveError('unavailable');
  }
  const timestamp = scheduled ? null : Date.parse(publishedAt as string);
  if (timestamp !== null && (!Number.isFinite(timestamp) || timestamp > now.getTime())) {
    throw new LegacyPrimaryArchiveError('unavailable');
  }
  const publication = {
    editorialRecordId: row.id, puzzleDate: date,
    puzzleNumber: row.puzzle_number as number,
    publishedAt: timestamp === null ? null : new Date(timestamp).toISOString(),
  };
  if (prepared) {
    const preparedAt = row.prepared_at;
    if (!isOriginalPrimaryPuzzleId(date, row.prepared_id) || row.prepared_date !== date
      || row.prepared_number !== String(row.puzzle_number) || row.prepared_revision !== String(row.revision)
      || row.prepared_schema !== '1' || row.prepared_ruleset !== 'points-v4'
      || typeof row.revision !== 'number' || !Number.isSafeInteger(row.revision)
      || row.revision < 0 || row.revision > 2147483647
      || typeof preparedAt !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(preparedAt)
      || !Number.isFinite(Date.parse(preparedAt)) || Date.parse(preparedAt) > now.getTime()
      || !validPrimaryPreparationDate(date,row.revision,preparedAt)) throw new LegacyPrimaryArchiveError('unavailable');
    return { ...publication, sealedPrimaryPuzzleId: row.prepared_id };
  }
  if (!marked) return publication;
  const receipt = row.receipt;
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) {
    throw new LegacyPrimaryArchiveError('unavailable');
  }
  const proof = receipt as Record<string, unknown>;
  const issuedAt = proof.issued_at;
  if (proof.puzzle_date !== date || proof.puzzle_number !== row.puzzle_number
    || !isOriginalPrimaryPuzzleId(date, proof.puzzle_id) || proof.ruleset_version !== 'points-v4'
    || typeof proof.editorial_revision !== 'number' || !Number.isSafeInteger(proof.editorial_revision)
    || proof.editorial_revision < 0 || proof.editorial_revision > 2147483647
    || typeof row.revision !== 'number' || !Number.isSafeInteger(row.revision)
    || row.revision > 2147483647 || row.revision < proof.editorial_revision + (scheduled ? 1 : 2)
    || typeof issuedAt !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(issuedAt)
    || !Number.isFinite(Date.parse(issuedAt)) || Date.parse(issuedAt) > now.getTime()
    || !validIssuanceDate(proof.issuance_mode, getPacificDailyDateString(new Date(issuedAt)), date)) {
    throw new LegacyPrimaryArchiveError('unavailable');
  }
  // Metadata provides a link candidate only. Replay revalidates the full marked receipt.
  return { ...publication, sealedPrimaryPuzzleId: proof.puzzle_id };
}

/**
 * Private primary editorial publication evidence, not permanent-v1 issuance.
 *
 * The editorial row's ID is NOT the historical gameplay/result puzzle ID, which
 * can be roster-fingerprint or deterministic-fallback based. This reader does
 * not mint permanent identity or authorize competitive scoring. The opt-in
 * marker projection supplies only a candidate link, revalidated on replay.
 */
export function listPrivateLegacyPrimaryDailyPublications(
  client: SupabaseClient, input?: Query, now?: Date, includeSealed?: false,
): Promise<LegacyPrimaryPublicationPage>;
export function listPrivateLegacyPrimaryDailyPublications(
  client: SupabaseClient, input: Query, now: Date, includeSealed: true, discover?: DiscoverFilter, signal?: AbortSignal,
): Promise<PrimaryArchivePublicationPage>;
export async function listPrivateLegacyPrimaryDailyPublications(
  client: SupabaseClient,
  input: Query = {},
  now: Date = new Date(),
  includeSealed = false,
  discover?: DiscoverFilter,
  signal?: AbortSignal,
): Promise<PrimaryArchivePublicationPage> {
  if (!Number.isFinite(now.getTime())) throw new LegacyPrimaryArchiveError('invalid');
  const today = getPacificDailyDateString(now);
  const query = parseInput(input, today, discover);
  if (discover && !includeSealed) throw new LegacyPrimaryArchiveError('invalid');
  try {
    // Old schema remains supported while the cutoff is absent. Active rollout
    // requires the new metadata column; never infer release mode from a timestamp.
    const preparedFrom = includeSealed ? requiredPreparedPrimaryStart() : null;
    const fields = includeSealed && requiredPrimaryStart() !== null
      ? SEALED_FIELDS.replace('issued_at)', 'issued_at,issuance_mode)') : includeSealed ? SEALED_FIELDS : FIELDS;
    const source = client.from('daily_editorial_puzzles').select(fields + (preparedFrom === null ? '' : PREPARED_FIELDS));
    const eligibility = 'and(status.eq.published,published_at.lte.' + now.toISOString()
      + (discover && preparedFrom !== null ? ',sealed_snapshot_date.not.is.null' : '')
      + '),and(status.eq.scheduled,sealed_snapshot_date.not.is.null)'
      + (preparedFrom === null ? '' : ',and(status.eq.scheduled,prepared_snapshot.not.is.null,puzzle_date.gte.' + preparedFrom + ')');
    let builder = (includeSealed ? source.or(eligibility) : source.eq('status', 'published'))
      .eq('version', 1).eq('lineup_contract_version', 1).lt('puzzle_date', today);
    if (!includeSealed) builder = builder.lte('published_at', now.toISOString());
    const ascending = discover?.order === 'oldest';
    if (discover) {
      builder = builder.gte('puzzle_date', OFFICIAL_DISCOVER_START);
      if (preparedFrom === null) builder = builder.not('sealed_snapshot_date', 'is', null);
      if (discover.date !== undefined) builder = builder.eq('puzzle_date', discover.date);
    }
    builder = builder.order('puzzle_date', { ascending });
    if (query.afterDate !== undefined) {
      builder = ascending ? builder.gt('puzzle_date', query.afterDate) : builder.lt('puzzle_date', query.afterDate);
    }
    if (signal) builder = builder.abortSignal(signal);
    const { data, error } = await builder.limit(query.pageSize + 1);
    if (error !== null || !Array.isArray(data) || data.length > query.pageSize + 1) {
      throw new LegacyPrimaryArchiveError('unavailable');
    }
    const rows = data.map(row => parseRow(row, today, now, includeSealed, preparedFrom));
    let previous = query.afterDate;
    for (const row of rows) {
      if ((previous !== undefined && (ascending ? row.puzzleDate <= previous : row.puzzleDate >= previous))
        || (discover && (row.sealedPrimaryPuzzleId === undefined || row.puzzleDate < OFFICIAL_DISCOVER_START
          || (discover.date !== undefined && row.puzzleDate !== discover.date)))) throw new LegacyPrimaryArchiveError('unavailable');
      previous = row.puzzleDate;
    }
    const page = rows.slice(0, query.pageSize);
    return {
      publications: page,
      nextCursor: rows.length > query.pageSize ? (page.at(-1)?.puzzleDate ?? null) : null,
    };
  } catch {
    throw new LegacyPrimaryArchiveError('unavailable');
  }
}
