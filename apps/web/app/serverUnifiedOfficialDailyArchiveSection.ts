import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import {
  isOfficialDailyArchiveVisible, isOriginalPrimaryArchiveReplayVisible, parseOfficialDailyArchiveCursor,
} from './serverOfficialDailyArchiveSection';
import { listPrivateLegacyPrimaryDailyPublications } from './serverLegacyPrimaryDailyArchiveCatalog';
import { listPrivateOfficialDailyArchivePage } from './serverOfficialDailyEditionCatalog';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { getOfficialDailyEditionPlayMode, isOfficialDailyEditionChooserVisible } from './serverOfficialDailyEditionChoice';
import { discoverMainMatches, OFFICIAL_DISCOVER_START, parseDiscoverFilter, DiscoverQueryError } from './officialDiscoverQuery';
import {
  mergePrivateOfficialDailyArchive, UnifiedDailyArchiveError,
  type UnifiedArchiveEntry, type UnifiedArchivePage, type UnifiedArchiveSources,
} from './unifiedOfficialDailyArchiveMerge';

type ArchiveQuery = Record<string, string | string[] | undefined>;
type Environment = Record<string, string | undefined>;
export const RECENT_OFFICIAL_DATES = 5;

/**
 * Joins published legacy primaries and frozen secondary metadata behind the
 * EXISTING default-OFF Archive gates. This is never gameplay/result authority.
 * Check cursor and Pacific clock before constructing a service-role client.
 */
export async function readPrivateUnifiedOfficialDailyArchive(
  query: ArchiveQuery,
  options: {
    environment?: Environment;
    createClient?: () => SupabaseClient;
    now?: Date;
  } = {},
): Promise<UnifiedArchivePage | null> {
  if (!isOfficialDailyArchiveVisible(options.environment)) return null;
  const cursor = parseOfficialDailyArchiveCursor(query);
  const now = options.now ?? new Date();
  if (!Number.isFinite(now.getTime()) || (cursor.after !== undefined
    && cursor.after.puzzleDate >= getPacificDailyDateString(now))) {
    throw new UnifiedDailyArchiveError('invalid');
  }
  const client = (options.createClient ?? createServerSupabaseClient)();
  return mergePrivateOfficialDailyArchive({
    primary: (q, clock) => isOriginalPrimaryArchiveReplayVisible(options.environment)
      ? listPrivateLegacyPrimaryDailyPublications(client, q, clock, true)
      : listPrivateLegacyPrimaryDailyPublications(client, q, clock),
    secondary: (q, clock) => listPrivateOfficialDailyArchivePage(client, q, clock),
  }, { ...cursor, pageSize: 30 }, now);
}

/** Global released metadata filtering, before keyset lookahead, not after rendering. */
export async function readPrivateOfficialDiscover(
  query: ArchiveQuery,
  options: { environment?: Environment; createClient?: () => SupabaseClient; now?: Date; signal?: AbortSignal; view?: 'status' | 'strip' | 'recent' | 'calendar' } = {},
): Promise<UnifiedArchivePage | null> {
  if (!isOfficialDailyArchiveVisible(options.environment)) return null;
  const now = options.now ?? new Date();
  if (!Number.isFinite(now.getTime())) throw new DiscoverQueryError();
  const today = getPacificDailyDateString(now);
  const filter = parseDiscoverFilter(query, today);
  const month = query.month;
  if (options.view === 'calendar' && (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)
    || month < OFFICIAL_DISCOVER_START.slice(0, 7) || month > today.slice(0, 7))) throw new DiscoverQueryError();
  const cursor = parseOfficialDailyArchiveCursor({
    ...(query.afterDate === undefined ? {} : { afterDate: query.afterDate }),
    ...(query.afterEdition === undefined ? {} : { afterEdition: query.afterEdition }),
  });
  if (cursor.after && (cursor.after.puzzleDate > today || cursor.after.puzzleDate < OFFICIAL_DISCOVER_START
    || (filter.date !== undefined && cursor.after.puzzleDate !== filter.date))) throw new DiscoverQueryError();
  if (today < OFFICIAL_DISCOVER_START || (filter.date !== undefined
    && (filter.date < OFFICIAL_DISCOVER_START || filter.date > today))) return { dates: [], nextCursor: null };
  const personal = options.view === 'status';
  const datesView = options.view === 'recent' || options.view === 'calendar';
  if ((personal || datesView) && cursor.after) throw new DiscoverQueryError();
  const timeout = personal || datesView ? AbortSignal.timeout(4500) : null;
  const signal = timeout && options.signal ? AbortSignal.any([timeout, options.signal]) : timeout ?? options.signal;
  const client = (options.createClient ?? createServerSupabaseClient)();
  const mainMatches = discoverMainMatches(filter, filter.date ?? today);
  const sources: UnifiedArchiveSources = {
    primary: (q, clock) => isOriginalPrimaryArchiveReplayVisible(options.environment) && mainMatches
      ? listPrivateLegacyPrimaryDailyPublications(client, q, clock, true, filter, signal)
      : Promise.resolve({ publications: [], nextCursor: null }),
    secondary: (q, clock) => listPrivateOfficialDailyArchivePage(client, q, clock, {
      ...filter, includeToday: isOfficialDailyEditionChooserVisible(options.environment),
    }, signal),
  };
  const discover = { order: filter.order, currentPrimary: discoverMainMatches(filter, today) };
  if (!options.view) return mergePrivateOfficialDailyArchive(sources, { ...cursor, pageSize: 30, discover }, now);
  if (options.view === 'strip') {
    const daily = await mergePrivateOfficialDailyArchive({
      primary: sources.primary, secondary: async () => ({ dates: [], nextCursor: null }),
    }, { discover: { order: 'newest', currentPrimary: true }, pageSize: 10 }, now);
    return { dates: daily.dates, nextCursor: null };
  }

  // A split day is complete only after the next date or end of catalog. Use
  // the same bounded traversal for date counts and personal filters/draws.
  const dates: { puzzleDate: string; editions: UnifiedArchiveEntry[] }[] = [];
  const seen = new Set<string>();
  let after: UnifiedArchivePage['nextCursor'] = null;
  if (options.view === 'calendar' && month !== today.slice(0, 7)) {
    const boundary = new Date(String(month) + '-01T00:00Z');
    boundary.setUTCMonth(boundary.getUTCMonth() + 1);
    // Exclude every edition on next month's first day (edition_number is int4).
    after = { puzzleDate: boundary.toISOString().slice(0, 10), editionNumber: 2_147_483_647 };
  }
  for (let i = 0; i < 5; i++) {
    const page: UnifiedArchivePage = await mergePrivateOfficialDailyArchive(sources, {
      pageSize: 99, discover, ...(after ? { after } : {}),
    }, now);
    for (const group of page.dates) {
      const last = dates.at(-1);
      if ((options.view === 'calendar' && group.puzzleDate.slice(0, 7) !== month)
        || (options.view === 'recent' && dates.length === RECENT_OFFICIAL_DATES && last?.puzzleDate !== group.puzzleDate)) {
        return { dates, nextCursor: null };
      }
      const editions = group.editions.filter(entry => {
        if (entry.puzzleId) {
          if (seen.has(entry.puzzleId)) throw new UnifiedDailyArchiveError('unavailable');
          seen.add(entry.puzzleId);
        }
        return personal || entry.kind === 'current-primary' || entry.kind === 'sealed-primary'
          || (entry.kind === 'official-secondary' && getOfficialDailyEditionPlayMode(entry, options.environment) === 'ranked');
      });
      if (!editions.length) continue;
      if (last?.puzzleDate === group.puzzleDate) last.editions.push(...editions);
      else dates.push({ puzzleDate: group.puzzleDate, editions });
    }
    after = page.nextCursor;
    if (!after) return { dates, nextCursor: null };
  }
  throw new UnifiedDailyArchiveError('unavailable');
}
