import 'server-only';
import {
  clonePermanentDailyIssuedClueSnapshot,
  getDailyPuzzleNumber,
  isOfficialDailyOccurrenceId,
  isOfficialDailyEditionKey,
  isOfficialDailyPositiveNumber,
  validateIssuedDailyCalendarDate,
  type PermanentDailyIssuedClueSnapshot,
} from '@initial-baseball/daily';
import { parseCustomLineupTitle, POINTS_V4_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import type { SupabaseClient } from '@supabase/supabase-js';

import type { OfficialDailyCompetitionMode } from './officialDailyCompetitionMode';
import { getPacificDailyDateString } from './getPacificDailyDateString';

const TABLE = 'official_daily_publications';
const COLUMNS = 'puzzle_id,puzzle_date,puzzle_number,edition_key,edition_number,title,schema_version,ruleset_version,clue_snapshot';
const COMPETITION_COLUMNS = `${COLUMNS},competition_mode` as const;
const PUZZLE_PREFIX = 'daily-ed-v1-';

export type PrivateOfficialDailyPublication = Readonly<{
  puzzleId: string;
  puzzleDate: string;
  puzzleNumber: number;
  editionKey: string;
  editionNumber: number;
  title: string;
  rulesetVersion: typeof POINTS_V4_DAILY_RULESET_VERSION;
  clueSnapshot: PermanentDailyIssuedClueSnapshot;
  competitionMode?: OfficialDailyCompetitionMode;
}>;

/**
 * Private service-role lookup by immutable occurrence ID.
 * This is NOT a public admission or serialization boundary. It returns answers
 * and unrevealed clues; future consumers must authorize game-date visibility,
 * progression, and purpose before releasing any projection to a browser.
 */
export async function readPrivateOfficialDailyPublication(
  client: SupabaseClient,
  puzzleId: string,
  releasedAsOf?: Date,
  includeCompetitionMode = false,
): Promise<PrivateOfficialDailyPublication | null> {
  if (typeof puzzleId !== 'string' || !puzzleId.startsWith(PUZZLE_PREFIX)
      || !isOfficialDailyOccurrenceId(puzzleId.slice(PUZZLE_PREFIX.length))) return null;

  try {
    const latestDate = releasedAsOf === undefined ? undefined : getPacificDailyDateString(releasedAsOf);
    let query = client.from(TABLE).select<string, Record<string, unknown>>(includeCompetitionMode ? COMPETITION_COLUMNS : COLUMNS).eq('puzzle_id', puzzleId);
    if (latestDate !== undefined) query = query.lte('puzzle_date', latestDate);
    const { data, error } = await query.maybeSingle();
    if (error !== null) throw new Error('Read failed.');
    if (data === null) return null;

    const row = data;
    const date = row.puzzle_date;
    if (row.puzzle_id !== puzzleId || typeof date !== 'string') {
      throw new Error('Invalid identity.');
    }
    validateIssuedDailyCalendarDate(date);
    if (latestDate !== undefined && date > latestDate) return null;
    if (!isOfficialDailyPositiveNumber(row.puzzle_number)
      || row.puzzle_number !== getDailyPuzzleNumber(date)
      || !isOfficialDailyPositiveNumber(row.edition_number) ||
      row.schema_version !== 1 || row.ruleset_version !== POINTS_V4_DAILY_RULESET_VERSION) {
      throw new Error('Invalid publication metadata.');
    }
    const key = row.edition_key;
    const title = row.title;
    if (!isOfficialDailyEditionKey(key) || typeof title !== 'string') throw new Error('Invalid edition metadata.');
    const parsedTitle = parseCustomLineupTitle(title);
    if (!parsedTitle.ok || parsedTitle.title !== title) throw new Error('Invalid title.');

    const mode = row.competition_mode;
    if (includeCompetitionMode && mode !== 'ranked' && mode !== 'legacy-practice') {
      throw new Error('Invalid competition mode.');
    }
    const clueSnapshot = clonePermanentDailyIssuedClueSnapshot(
      row.clue_snapshot as PermanentDailyIssuedClueSnapshot,
    );
    return {
      puzzleId,
      puzzleDate: date,
      puzzleNumber: row.puzzle_number as number,
      editionKey: key,
      editionNumber: row.edition_number as number,
      title,
      rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION,
      clueSnapshot,
      ...(includeCompetitionMode && (mode === 'ranked' || mode === 'legacy-practice') ? { competitionMode: mode } : {}),
    };
  } catch {
    // Never expose PostgREST details, future canonical IDs, or unrevealed hints.
    throw new Error('Unable to read official Daily publication.');
  }
}
