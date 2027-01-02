import 'server-only';
import { recentWithCounts } from './serverRecentCounts';
import { getDailyPuzzleNumber, validateIssuedDailyCalendarDate } from '@initial-baseball/daily';
import { requiredPreparedPrimaryStart } from './forwardPrimaryPolicy';
import { isIssuanceBoundCompetitionEnabled } from './officialDailyCompetitionMode';
import { OFFICIAL_DISCOVER_START } from './officialDiscoverQuery';
import { MAIN_LINEUP_TITLE, primaryLineupTitle } from './officialLineupDisplay';
import { datedMainPath } from './officialMainNavigation';
import { isAuthoritativeOriginalPrimaryReadEnabled } from './originalPrimaryReadAvailability';
import { isOriginalPrimaryPuzzleId, originalPrimaryReplayPath } from './originalPrimaryReplayIdentity';
import { primarySignedCutover } from './primarySignedCohort';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { readCurrentFrozenPrimaryIdentity } from './serverAuthoritativeOriginalPrimary';
import { publicHighlight } from './serverCommunity';
import { isOriginalPrimaryArchiveReplayVisible } from './serverOfficialDailyArchiveSection';
import { parseOfficialCatalogRow } from './serverOfficialDailyEditionCatalog';
import { getOfficialDailyEditionPlayMode, isOfficialDailyEditionChooserVisible,
  isOfficialDailyEditionCompetitiveVisible } from './serverOfficialDailyEditionChoice';
import { createServerSupabaseClient } from './serverSupabaseClient';

export type Highlight = { puzzleId: string; title: string; plays: number | null } & (
  { creator: string; creatorKey: string; publishedAt: string } |
  { puzzleDate: string; puzzleNumber: number }
);
export type Highlights = { kind: 'hot' | 'recent'; items: Highlight[] };

function unavailable(): never { throw new Error('Highlights unavailable'); }

function namedAdmission(today: string) {
  const bound = isIssuanceBoundCompetitionEnabled();
  const last = isOfficialDailyEditionChooserVisible() ? today
    : new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  const ids = !isOfficialDailyEditionCompetitiveVisible() ? [] : bound ? null
    : process.env.OFFICIAL_DAILY_COMPETITIVE_PRODUCTION_PUZZLE_IDS?.split(',').map(id => id.trim()) ?? [];
  return { bound, last, ids };
}

// Keep status, scores and server publication records out of the transport.
export async function readDiscoverHighlights(now = new Date()): Promise<Highlights> {
  const { bound, last, ids } = namedAdmission(getPacificDailyDateString(now));
  const { data, error } = await createServerSupabaseClient().rpc('discover_highlights_v1', {
    p_first_day: OFFICIAL_DISCOVER_START, p_last_day: last, p_ranked_ids: ids,
  }).abortSignal(AbortSignal.timeout(2500));
  if (error || !data || (data.kind !== 'hot' && data.kind !== 'recent')
      || !Array.isArray(data.items) || data.items.length > 3 || (data.kind === 'hot' && data.items.length < 2)) unavailable();

  const items: Highlight[] = data.items.map((row: Record<string, unknown>) => {
    const plays = data.kind === 'hot' ? row.plays : null;
    if (data.kind === 'hot' && (typeof plays !== 'number' || !Number.isSafeInteger(plays) || plays < 1)) unavailable();
    const count = typeof plays === 'number' ? plays : null;
    if ('puzzleId' in row) {
      const item = publicHighlight(row);
      if (Date.parse(item.publishedAt) > now.getTime() + 5000) unavailable();
      return { ...item, plays: count };
    }
    const day = row.puzzle_date;
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)
        || day < OFFICIAL_DISCOVER_START || day > last) unavailable();
    const entry = parseOfficialCatalogRow(row, day, 'discovery', bound);
    if (getOfficialDailyEditionPlayMode(entry) !== 'ranked') unavailable();
    const { puzzleId, puzzleDate, puzzleNumber, title } = entry;
    return { puzzleId, puzzleDate, puzzleNumber, title, plays: count };
  });
  if (new Set(items.map(item => item.puzzleId)).size !== items.length) unavailable();
  return { kind: data.kind, items };
}

export type RankedItem = { lifetimePlays?: number; puzzleId: string; title: string; plays: number | null; rank: number | null } & (
  { creator: string; creatorKey: string; publishedAt: string; atBats: number } |
  { puzzleDate: string; puzzleNumber: number; primary: boolean; href: string }
);
export type RankedLineups = { kind: 'hot' | 'recent'; items: RankedItem[] };

const COMMUNITY = ['puzzleId', 'title', 'creator', 'creatorKey', 'publishedAt', 'atBats'];
const PRIMARY = ['primary', 'puzzle_id', 'puzzle_date', 'puzzle_number', 'ruleset_version'];
const NAMED = ['puzzle_id', 'puzzle_date', 'puzzle_number', 'ruleset_version', 'title', 'edition_number',
  'edition_key', 'schema_version', 'competition_mode'];

function exact(value: unknown, keys: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length
      || !keys.every(key => Object.hasOwn(value, key))) unavailable();
}

// Only Community and primary publication times are public. Named issuance
// time stays in SQL, including for tie-breaking and the Recent fallback.
function checkPublicationOrder(items: RankedItem[], now: Date) {
  const micros = (time: string) => time.slice(0, 19) + (time.match(/\.(\d+)/)?.[1] ?? '').padEnd(6, '0');
  const cutoff = micros(now.toISOString());
  let previous: { time: string; id: string; plays: number | null } | undefined;
  for (const item of items) {
    let time: string;
    if ('publishedAt' in item) {
      const published = micros(item.publishedAt);
      if (published > cutoff) unavailable();
      // A primary opens at Pacific midnight. At that exact instant the
      // Community ID sorts first, just as it does later that Pacific day.
      time = getPacificDailyDateString(new Date(item.publishedAt)) + published;
    } else if (item.primary) time = item.puzzleDate;
    else continue;
    if (previous && item.plays === previous.plays && (time > previous.time
      || (time === previous.time && item.puzzleId <= previous.id))) unavailable();
    previous = { time, id: item.puzzleId, plays: item.plays };
  }
}

/** One shared deadline for the read-only identity proof and the complete snapshot.
 * No issuance, client selection, per-row lookup or partial rankings. */
export async function readRankedLineups(request: AbortSignal): Promise<RankedLineups> {
  const today = getPacificDailyDateString();
  const { last, ids } = namedAdmission(today);
  const archive = isOriginalPrimaryArchiveReplayVisible();
  const started = performance.now();
  const signal = AbortSignal.any([request, AbortSignal.timeout(3500)]);
  signal.throwIfAborted();
  const db = createServerSupabaseClient();
  const current = isAuthoritativeOriginalPrimaryReadEnabled()
    ? await readCurrentFrozenPrimaryIdentity(db, today, signal) : null;
  if (current && (current.puzzleDate !== today || current.puzzleNumber !== getDailyPuzzleNumber(today)
    || !isOriginalPrimaryPuzzleId(today, current.puzzleId))) unavailable();
  if (signal.aborted || getPacificDailyDateString() !== today) unavailable();
  const { data, error }: { data: unknown; error: unknown } = await db.rpc('discover_lineups_v2', {
    p_first_day: OFFICIAL_DISCOVER_START, p_last_day: last, p_ranked_ids: ids,
    p_current_primary_id: current?.puzzleId ?? null, p_include_archive: archive,
    p_prepared_from: requiredPreparedPrimaryStart(), p_signed_from: primarySignedCutover(),
  }).abortSignal(signal);
  if (error || signal.aborted) unavailable();
  exact(data, ['kind', 'items']);
  const { kind, items: rows } = data;
  if ((kind !== 'hot' && kind !== 'recent') || !Array.isArray(rows)
    || rows.length > 545 || (kind === 'hot' && rows.length < 2)) unavailable();

  const seen = new Set<string>();
  const bylines = new Map<string, string>();
  function unique(key: string) {
    if (seen.has(key)) unavailable();
    seen.add(key);
  }
  let lastPlays = Infinity;
  const items = rows.map((row: unknown, index): RankedItem => {
    if (!row || typeof row !== 'object') unavailable();
    const fields = Object.hasOwn(row, 'puzzleId') ? COMMUNITY : Object.hasOwn(row, 'primary') ? PRIMARY : NAMED;
    exact(row, kind === 'hot' ? [...fields, 'plays', 'rank'] : fields);
    let plays: number | null = null;
    if (kind === 'hot') {
      if (row.rank !== index + 1 || typeof row.plays !== 'number' || !Number.isSafeInteger(row.plays)
        || row.plays < 1 || row.plays > lastPlays) unavailable();
      plays = row.plays;
      lastPlays = plays;
    }
    const activity = { plays, rank: kind === 'hot' ? index + 1 : null };
    if (fields === COMMUNITY) {
      const item = publicHighlight(row);
      unique(item.puzzleId);
      const name = bylines.get(item.creatorKey);
      if (name && name !== item.creator) unavailable();
      bylines.set(item.creatorKey, item.creator);
      return { ...item, ...activity };
    }
    const day = row.puzzle_date;
    if (typeof day !== 'string' || day < OFFICIAL_DISCOVER_START || day > today) unavailable();
    validateIssuedDailyCalendarDate(day);
    if (fields === PRIMARY) {
      const puzzleId = row.puzzle_id;
      const puzzleNumber = getDailyPuzzleNumber(day);
      if (row.primary !== true || !isOriginalPrimaryPuzzleId(day, puzzleId) || row.puzzle_number !== puzzleNumber
        || row.ruleset_version !== 'points-v4' || (day === today ? puzzleId !== current?.puzzleId : !archive)) unavailable();
      unique(day);
      return { puzzleId, puzzleDate: day, puzzleNumber, primary: true, title: primaryLineupTitle(day, MAIN_LINEUP_TITLE),
        href: day === today ? datedMainPath(day) : originalPrimaryReplayPath(day, puzzleId), ...activity };
    }
    // V2 always includes competition_mode, even with the legacy ID allowlist.
    const entry = parseOfficialCatalogRow(row, day, 'discovery', true);
    const { puzzleId, puzzleDate, puzzleNumber, title } = entry;
    if (day > last || (ids && !ids.includes(puzzleId)) || getOfficialDailyEditionPlayMode(entry) !== 'ranked') unavailable();
    unique(puzzleId);
    unique(day + '/number/' + entry.editionNumber);
    unique(day + '/key/' + entry.editionKey);
    return { puzzleId, puzzleDate, puzzleNumber, primary: false, title, ...activity,
      href: '/daily/editions/' + encodeURIComponent(puzzleId) + '?date=' + encodeURIComponent(day) };
  });
  checkPublicationOrder(items, new Date());
  if (signal.aborted || getPacificDailyDateString() !== today) unavailable();
  if (kind === 'hot') return { kind, items };
  // A slow optional provider must never invalidate an admitted list.
  const budget = Math.min(900, 3400 - (performance.now() - started));
  const counted = budget > 0 ? await recentWithCounts(items, signal, budget) : items;
  if (request.aborted || getPacificDailyDateString() !== today) unavailable();
  return { kind, items: counted };
}
