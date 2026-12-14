import 'server-only';
import type { DailyPuzzle } from '@initial-baseball/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { OfficialDailyCompetitionMode } from './officialDailyCompetitionMode';
import { materializeOfficialDailyIssuedPuzzle } from './permanentDailyPuzzleMaterialization';
import { readPrivateOfficialDailyPublication } from './serverPrivateOfficialDailyPublicationReader';

/** Load a released edition for private gameplay. Never serialize its answer-bearing return value. */
export async function readReleasedOfficialDailyPuzzle(
  client: SupabaseClient,
  puzzleId: string,
  now: Date = new Date(),
  requiredMode?: OfficialDailyCompetitionMode,
): Promise<DailyPuzzle | null> {
  const publication = await readPrivateOfficialDailyPublication(client, puzzleId, now, requiredMode !== undefined);
  if (publication === null || (requiredMode !== undefined && publication.competitionMode !== requiredMode)) return null;
  return materializeOfficialDailyIssuedPuzzle(publication);
}
