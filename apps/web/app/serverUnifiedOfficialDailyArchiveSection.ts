import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import {
  isOfficialDailyArchiveVisible, isOriginalPrimaryArchiveReplayVisible, parseOfficialDailyArchiveCursor,
} from './serverOfficialDailyArchiveSection';
import { listPrivateLegacyPrimaryDailyPublications } from './serverLegacyPrimaryDailyArchiveCatalog';
import { listPrivateOfficialDailyArchivePage } from './serverOfficialDailyEditionCatalog';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { isOfficialDailyEditionChooserVisible } from './serverOfficialDailyEditionChoice';
import { discoverMainMatches, OFFICIAL_DISCOVER_START, parseDiscoverFilter, DiscoverQueryError } from './officialDiscoverQuery';
import {
  mergePrivateOfficialDailyArchive, UnifiedDailyArchiveError,
  type UnifiedArchivePage,
} from './unifiedOfficialDailyArchiveMerge';

type ArchiveQuery = Record<string, string | string[] | undefined>;
type Environment = Record<string, string | undefined>;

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
  options: { environment?: Environment; createClient?: () => SupabaseClient; now?: Date; signal?: AbortSignal } = {},
): Promise<UnifiedArchivePage | null> {
  if (!isOfficialDailyArchiveVisible(options.environment)) return null;
  const now = options.now ?? new Date();
  if (!Number.isFinite(now.getTime())) throw new DiscoverQueryError();
  const today = getPacificDailyDateString(now);
  const filter = parseDiscoverFilter(query, today);
  const cursor = parseOfficialDailyArchiveCursor({
    ...(query.afterDate === undefined ? {} : { afterDate: query.afterDate }),
    ...(query.afterEdition === undefined ? {} : { afterEdition: query.afterEdition }),
  });
  if (cursor.after && (cursor.after.puzzleDate > today || cursor.after.puzzleDate < OFFICIAL_DISCOVER_START
    || (filter.date !== undefined && cursor.after.puzzleDate !== filter.date))) throw new DiscoverQueryError();
  if (today < OFFICIAL_DISCOVER_START || (filter.date !== undefined
    && (filter.date < OFFICIAL_DISCOVER_START || filter.date > today))) return { dates: [], nextCursor: null };
  const client = (options.createClient ?? createServerSupabaseClient)();
  const mainMatches = discoverMainMatches(filter, filter.date ?? today);
  return mergePrivateOfficialDailyArchive({
    primary: (q, clock) => isOriginalPrimaryArchiveReplayVisible(options.environment) && mainMatches
      ? listPrivateLegacyPrimaryDailyPublications(client, q, clock, true, filter, options.signal)
      : Promise.resolve({ publications: [], nextCursor: null }),
    secondary: (q, clock) => listPrivateOfficialDailyArchivePage(client, q, clock, {
      ...filter, includeToday: isOfficialDailyEditionChooserVisible(options.environment),
    }, options.signal),
  }, { ...cursor, pageSize: 30, discover: { order: filter.order, currentPrimary: discoverMainMatches(filter, today) } }, now);
}
