import 'server-only';
import {
  getDailyPuzzleNumber,
  isOfficialDailyEditionKey,
  isOfficialDailyOccurrenceId,
  isOfficialDailyPositiveNumber,
  validateIssuedDailyCalendarDate,
} from '@initial-baseball/daily';
import {
  parseCustomLineupTitle,
  POINTS_V4_DAILY_RULESET_VERSION,
} from '@initial-baseball/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isIssuanceBoundCompetitionEnabled, type OfficialDailyCompetitionMode } from './officialDailyCompetitionMode';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { compareDiscoverSlots, discoverTitlePattern, OFFICIAL_DISCOVER_START,
  type DiscoverCatalogFilter } from './officialDiscoverQuery';

const TABLE = 'official_daily_publications';
// Never select clue_snapshot or other answer-bearing columns for discovery.
const COLUMNS = 'puzzle_id,puzzle_date,puzzle_number,edition_key,edition_number,title,schema_version,ruleset_version';
const COMPETITION_COLUMNS = `${COLUMNS},competition_mode` as const;
const PREFIX = 'daily-ed-v1-';
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

export type OfficialDailyCatalogEdition = Readonly<{
  puzzleId: string;
  puzzleDate: string;
  puzzleNumber: number;
  editionNumber: number;
  editionKey: string;
  title: string;
  competitionMode?: OfficialDailyCompetitionMode;
}>;

export type OfficialDailyCatalogPage = Readonly<{
  puzzleDate: string;
  editions: readonly OfficialDailyCatalogEdition[];
  /** Last returned edition number; null when no additional page exists. */
  nextCursor: number | null;
}>;

export class OfficialDailyCatalogError extends Error {
  constructor(readonly kind: 'invalid' | 'unavailable') {
    super('Official Daily edition catalog is unavailable.');
    this.name = 'OfficialDailyCatalogError';
  }
}

type CatalogQuery = Readonly<{
  puzzleDate: string;
  afterEditionNumber?: number;
  pageSize?: number;
}>;

/** Validate private browse parameters before querying any publication metadata. */
function parseQuery(query: CatalogQuery): Required<Pick<CatalogQuery, 'puzzleDate' | 'pageSize'>> & {
  afterEditionNumber: number | undefined;
} {
  if (query === null || typeof query !== 'object' || Array.isArray(query)
      || typeof query.puzzleDate !== 'string') {
    throw new OfficialDailyCatalogError('invalid');
  }
  try {
    validateIssuedDailyCalendarDate(query.puzzleDate);
  } catch {
    throw new OfficialDailyCatalogError('invalid');
  }
  const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE
      || (query.afterEditionNumber !== undefined
          && !isOfficialDailyPositiveNumber(query.afterEditionNumber))) {
    throw new OfficialDailyCatalogError('invalid');
  }
  return { puzzleDate: query.puzzleDate, pageSize, afterEditionNumber: query.afterEditionNumber };
}

/** Reject malformed, cross-date, or answer-bearing publication metadata. */
export function parseOfficialCatalogRow(
  value: unknown, expectedDate: string, purpose: 'discovery' | 'exact-link', includeMode: boolean,
): OfficialDailyCatalogEdition {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new OfficialDailyCatalogError('unavailable');
  }
  const row = value as Record<string, unknown>;
  const puzzleId = row.puzzle_id;
  const title = row.title;
  if (typeof puzzleId !== 'string' || !puzzleId.startsWith(PREFIX)
      || !isOfficialDailyOccurrenceId(puzzleId.slice(PREFIX.length))
      || row.puzzle_date !== expectedDate
      || !isOfficialDailyPositiveNumber(row.puzzle_number)
      || row.puzzle_number !== getDailyPuzzleNumber(expectedDate)
      || !isOfficialDailyPositiveNumber(row.edition_number)
      // Edition one is reserved in discovery. Older issued links can have signed attempts.
      || (purpose === 'discovery' && row.edition_number < 2)
      || !isOfficialDailyEditionKey(row.edition_key)
      || typeof title !== 'string'
      || row.schema_version !== 1
      || row.ruleset_version !== POINTS_V4_DAILY_RULESET_VERSION) {
    throw new OfficialDailyCatalogError('unavailable');
  }
  const mode = row.competition_mode;
  if (includeMode && mode !== 'legacy-practice' && mode !== 'ranked') {
    throw new OfficialDailyCatalogError('unavailable');
  }
  const parsedTitle = parseCustomLineupTitle(title);
  if (!parsedTitle.ok) {
    throw new OfficialDailyCatalogError('unavailable');
  }
  return {
    puzzleId,
    puzzleDate: expectedDate,
    puzzleNumber: row.puzzle_number,
    editionNumber: row.edition_number,
    editionKey: row.edition_key,
    title,
    ...(includeMode && (mode === 'legacy-practice' || mode === 'ranked') ? { competitionMode: mode } : {}),
  };
}

/**
 * Read one complete, bounded page of an official date's published editions.
 *
 * A single date may contain arbitrarily many editions. Keyset pagination avoids
 * silently truncating a date or imposing a fixed number of puzzles.
 *
 * The table contains only immutable issued publications. Future Pacific dates
 * return no results without storage access. This server-only reader is NOT an
 * authorized public browse route; activation still requires client and scoring
 * isolation. Errors deliberately contain no provider details or private clues.
 */
export async function listPrivateOfficialDailyEditionsByDate(
  client: SupabaseClient,
  input: CatalogQuery,
  now: Date = new Date(),
  signal?: AbortSignal,
): Promise<OfficialDailyCatalogPage> {
  const query = parseQuery(input);
  if (query.puzzleDate > getPacificDailyDateString(now)) {
    return { puzzleDate: query.puzzleDate, editions: [], nextCursor: null };
  }

  try {
    const after = query.afterEditionNumber;
    const includeMode = isIssuanceBoundCompetitionEnabled();
    let builder = client.from(TABLE).select<string, Record<string, unknown>>(includeMode ? COMPETITION_COLUMNS : COLUMNS)
      .eq('puzzle_date', query.puzzleDate)
      // Edition 1 is reserved for legacy primary Daily, never secondary discovery.
      .gte('edition_number', 2)
      .order('edition_number', { ascending: true });
    if (after !== undefined) builder = builder.gt('edition_number', after);
    if (signal) builder = builder.abortSignal(signal);
    const { data, error } = await builder.limit(query.pageSize + 1);
    if (error !== null || !Array.isArray(data) || data.length > query.pageSize + 1) {
      throw new OfficialDailyCatalogError('unavailable');
    }
    const editions = data.map(row => parseOfficialCatalogRow(row, query.puzzleDate, 'discovery', includeMode));
    let last = after ?? 0;
    for (const edition of editions) {
      if (edition.editionNumber <= last) throw new OfficialDailyCatalogError('unavailable');
      last = edition.editionNumber;
    }
    const page = editions.slice(0, query.pageSize);
    return {
      puzzleDate: query.puzzleDate,
      editions: page,
      nextCursor: editions.length > query.pageSize
        ? (page.at(-1)?.editionNumber ?? null) : null,
    };
  } catch {
    throw new OfficialDailyCatalogError('unavailable');
  }
}

type ArchiveCursor = Readonly<{ puzzleDate: string; editionNumber: number }>;
type ArchiveEditionGroup = { puzzleDate: string; editions: OfficialDailyCatalogEdition[] };

/** Read completed-Pacific-day archive metadata newest first, continuing within arbitrarily large dates. */
export async function listPrivateOfficialDailyArchivePage(
  client: SupabaseClient,
  input: Readonly<{ after?: ArchiveCursor; pageSize?: number }> = {},
  now: Date = new Date(),
  discover?: DiscoverCatalogFilter,
  signal?: AbortSignal,
): Promise<{ dates: ArchiveEditionGroup[]; nextCursor: ArchiveCursor | null }> {
  const today = getPacificDailyDateString(now);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new OfficialDailyCatalogError('invalid');
  const after = input.after;
  if (after !== undefined && (!after || typeof after !== 'object' || Array.isArray(after))) throw new OfficialDailyCatalogError('invalid');
  const { pageSize } = parseQuery({
    puzzleDate: after === undefined ? today : after.puzzleDate,
    ...(after === undefined ? {} : { afterEditionNumber: after.editionNumber }),
    ...(input.pageSize === undefined ? {} : { pageSize: input.pageSize }),
  });
  if (after !== undefined && (!isOfficialDailyPositiveNumber(after.editionNumber) || (discover ? after.puzzleDate > today : after.puzzleDate >= today))) {
    throw new OfficialDailyCatalogError('invalid');
  }
  try {
    const ascending = discover?.order === 'oldest';
    const includeMode = isIssuanceBoundCompetitionEnabled();
    const source = client.from(TABLE).select<string, Record<string, unknown>>(includeMode ? COMPETITION_COLUMNS : COLUMNS);
    let query = (discover?.includeToday ? source.lte('puzzle_date', today) : source.lt('puzzle_date', today))
      // Historical QA may retain edition-one publications with signed attempts.
      // Filter them at storage before lookahead/cursors; never rewrite their IDs.
      .gte('edition_number', 2)
      .order('puzzle_date', { ascending }).order('edition_number', { ascending: true });
    if (discover) {
      query = query.gte('puzzle_date', OFFICIAL_DISCOVER_START);
      if (discover.date !== undefined) query = query.eq('puzzle_date', discover.date);
      if (discover.title !== undefined) query = query.filter('title', 'imatch', discoverTitlePattern(discover.title));
    }
    if (after !== undefined) {
      // Both interpolated values passed strict calendar/integer validation above.
      query = query.or(`puzzle_date.${ascending ? 'gt' : 'lt'}.${after.puzzleDate},and(puzzle_date.eq.${after.puzzleDate},edition_number.gt.${after.editionNumber})`);
    }
    if (signal) query = query.abortSignal(signal);
    const { data, error } = await query.limit(pageSize + 1);
    if (error !== null || !Array.isArray(data) || data.length > pageSize + 1) throw new OfficialDailyCatalogError('unavailable');
    const dates: ArchiveEditionGroup[] = [];
    let previous = after;
    let lastReturned: ArchiveCursor | null = null;
    for (const [index, row] of data.entries()) {
      if (typeof row?.puzzle_date !== 'string' || (discover?.includeToday ? row.puzzle_date > today : row.puzzle_date >= today)
        || (discover && (row.puzzle_date < OFFICIAL_DISCOVER_START || (discover.date !== undefined && row.puzzle_date !== discover.date)))) {
        throw new OfficialDailyCatalogError('unavailable');
      }
      validateIssuedDailyCalendarDate(row.puzzle_date);
      const edition = parseOfficialCatalogRow(row, row.puzzle_date, 'discovery', includeMode);
      if (previous && compareDiscoverSlots(edition, previous, discover?.order ?? 'newest') <= 0) {
        throw new OfficialDailyCatalogError('unavailable');
      }
      previous = { puzzleDate: edition.puzzleDate, editionNumber: edition.editionNumber };
      if (index === pageSize) break;
      lastReturned = previous;
      const group = dates.at(-1);
      if (group?.puzzleDate === edition.puzzleDate) group.editions.push(edition);
      else dates.push({ puzzleDate: edition.puzzleDate, editions: [edition] });
    }
    return { dates, nextCursor: data.length > pageSize ? lastReturned : null };
  } catch {
    throw new OfficialDailyCatalogError('unavailable');
  }
}

/** Resolve an exact released edition independently of chooser pagination. */
export async function readReleasedOfficialDailyEdition(
  client: SupabaseClient, puzzleId: string, puzzleDate?: string, now = new Date(), signal?: AbortSignal,
): Promise<OfficialDailyCatalogEdition | null> {
  if (puzzleDate !== undefined) parseQuery({ puzzleDate });
  const today = getPacificDailyDateString(now);
  if (!puzzleId.startsWith(PREFIX) || !isOfficialDailyOccurrenceId(puzzleId.slice(PREFIX.length))
      || (puzzleDate !== undefined && puzzleDate > today)) return null;
  try {
    const includeMode = isIssuanceBoundCompetitionEnabled();
    const query = client.from(TABLE).select<string, Record<string, unknown>>(includeMode ? COMPETITION_COLUMNS : COLUMNS)
      .eq('puzzle_id', puzzleId);
    const exact = puzzleDate === undefined ? query.lte('puzzle_date', today) : query.eq('puzzle_date', puzzleDate);
    const { data, error } = await (signal ? exact.abortSignal(signal) : exact).limit(1);
    if (error || !Array.isArray(data) || data.length > 1) throw new OfficialDailyCatalogError('unavailable');
    if (data.length === 0) return null;
    const storedDate: unknown = data[0]?.puzzle_date;
    if (typeof storedDate !== 'string') throw new OfficialDailyCatalogError('unavailable');
    validateIssuedDailyCalendarDate(storedDate);
    if (storedDate > today) return null;
    const edition = parseOfficialCatalogRow(data[0], puzzleDate ?? storedDate, 'exact-link', includeMode);
    return edition.puzzleId === puzzleId ? edition : null;
  } catch {
    throw new OfficialDailyCatalogError('unavailable');
  }
}

export async function readReleasedOfficialDailyTitle(
  client: SupabaseClient, puzzleId: string, puzzleDate: string, now = new Date(),
): Promise<string | null> {
  return (await readReleasedOfficialDailyEdition(client, puzzleId, puzzleDate, now))?.title ?? null;
}
