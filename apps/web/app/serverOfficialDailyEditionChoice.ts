import 'server-only';
import { isOfficialDailyOccurrenceId } from '@initial-baseball/daily/official-edition-identity';
import {
  listPrivateOfficialDailyEditionsByDate, OfficialDailyCatalogError,
  type OfficialDailyCatalogEdition,
} from './serverOfficialDailyEditionCatalog';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { isIssuanceBoundCompetitionEnabled } from './officialDailyCompetitionMode';
import { getPacificDailyDateString } from './getPacificDailyDateString';

export type OfficialDailyEditionChoicePage = Awaited<ReturnType<typeof listPrivateOfficialDailyEditionsByDate>>;
type Environment = Record<string, string | undefined>;
const REQUIRED_PRACTICE_FLAGS = [
  'OFFICIAL_DAILY_EDITION_PRACTICE_UI_ENABLED',
  'OFFICIAL_DAILY_EDITION_HTTP_ENABLED',
  'OFFICIAL_DAILY_EDITION_PRIVATE_RUNTIME_ENABLED',
] as const;

/** Archive links and the destination route must share the same release gates. */
export function isOfficialDailyEditionPracticeVisible(env: Environment = process.env): boolean {
  return REQUIRED_PRACTICE_FLAGS.every(flag => env[flag] === 'true');
}

/** This is a QA-only scored UI; the same route remains practice in production. */
export function isOfficialDailyEditionCompetitivePreviewVisible(env: Environment = process.env): boolean {
  return isOfficialDailyEditionPracticeVisible(env) && env.VERCEL_ENV === 'preview'
    && env.OFFICIAL_DAILY_COMPETITIVE_UI_QA === 'true'
    && env.OFFICIAL_DAILY_EDITION_COMPETITIVE_HTTP_ENABLED === 'true';
}

/**
 * Shared scored-play admission for the UI, Archive labels and competitive POST.
 * Preview QA keeps its existing isolated gate; production requires a distinct,
 * explicit release switch. Neither branch activates on missing/noncanonical flags.
 */
export function isOfficialDailyEditionCompetitiveVisible(env: Environment = process.env): boolean {
  if (!isOfficialDailyEditionPracticeVisible(env)
      || env.OFFICIAL_DAILY_EDITION_COMPETITIVE_HTTP_ENABLED !== 'true') return false;
  if (env.VERCEL_ENV === 'preview') return env.OFFICIAL_DAILY_COMPETITIVE_UI_QA === 'true';
  return env.VERCEL_ENV === 'production'
    && env.OFFICIAL_DAILY_COMPETITIVE_PRODUCTION_ENABLED === 'true';
}

/** Production ranks only explicitly selected immutable editions. */
export function isOfficialDailyEditionCompetitiveForPuzzle(puzzleId: string, env: Environment = process.env): boolean {
  if (!isOfficialDailyEditionCompetitiveVisible(env)) return false;
  if (env.VERCEL_ENV === 'preview') return true;
  const prefix = 'daily-ed-v1-';
  const ids = env.OFFICIAL_DAILY_COMPETITIVE_PRODUCTION_PUZZLE_IDS?.split(',').map(id => id.trim());
  return ids?.every(id => id.startsWith(prefix) && isOfficialDailyOccurrenceId(id.slice(prefix.length))) === true
    && ids.includes(puzzleId);
}

export function getOfficialDailyEditionPlayMode(
  edition: Pick<OfficialDailyCatalogEdition, 'puzzleId' | 'competitionMode'>,
  env: Environment = process.env,
): 'ranked' | 'practice' | 'unavailable' {
  if (!isIssuanceBoundCompetitionEnabled(env)) {
    return isOfficialDailyEditionCompetitiveForPuzzle(edition.puzzleId, env) ? 'ranked' : 'practice';
  }
  if (edition.competitionMode === 'legacy-practice') return 'practice';
  return edition.competitionMode === 'ranked' && isOfficialDailyEditionCompetitiveVisible(env)
    ? 'ranked' : 'unavailable';
}

export function isOfficialDailyCompetitiveRequestEnabled(
  puzzleId: string, env: Environment = process.env,
): boolean {
  return isIssuanceBoundCompetitionEnabled(env)
    ? isOfficialDailyEditionCompetitiveVisible(env)
    : isOfficialDailyEditionCompetitiveForPuzzle(puzzleId, env);
}

export function isOfficialDailyEditionChooserVisible(env: Environment = process.env): boolean {
  return env.OFFICIAL_DAILY_EDITION_CHOICE_ENABLED === 'true'
    && isOfficialDailyEditionPracticeVisible(env);
}

/** Only a positive keyset cursor is accepted; URL tracking keys are not authority. */
function parseCursor(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,14}$/.test(value)) {
    throw new OfficialDailyCatalogError('invalid');
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new OfficialDailyCatalogError('invalid');
  return n;
}

/** Server-only selection: flags before service access, cursor before DB client, Pacific today only. */
export async function readCurrentOfficialDailyEditionChoice(
  query: Readonly<{
    afterEdition?: string | string[] | undefined;
    cursorDate?: string | string[] | undefined;
  }>,
  options: {
    environment?: Environment;
    now?: Date;
    createClient?: typeof createServerSupabaseClient;
    signal?: AbortSignal;
  } = {},
): Promise<OfficialDailyEditionChoicePage | null> {
  if (!isOfficialDailyEditionChooserVisible(options.environment)) return null;
  const now = options.now ?? new Date();
  const puzzleDate = getPacificDailyDateString(now);
  const after = parseCursor(query?.afterEdition);
  // Keysets are valid only for the original Pacific game day. After midnight,
  // reject the stale page instead of quietly skipping entries in the new day.
  if ((after === undefined) !== (query?.cursorDate === undefined)
      || (after !== undefined && query.cursorDate !== puzzleDate)) {
    throw new OfficialDailyCatalogError('invalid');
  }
  return listPrivateOfficialDailyEditionsByDate(
    (options.createClient ?? createServerSupabaseClient)(),
    {
      puzzleDate,
      ...(after === undefined ? {} : { afterEditionNumber: after }),
      pageSize: 30,
    },
    now, options.signal,
  );
}
