import 'server-only';
import { createDailyNineComparisonService, getDailyPuzzleNumber } from '@initial-baseball/daily';
import { DAILY_NINE_COMPARISON_API_SCHEMA_VERSION, POINTS_V4_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import { createOfficialDailyAttemptReservationService } from './officialDailyAttemptReservation';
import { createSupabaseOfficialDailyAttemptReservationStore } from './supabaseOfficialDailyAttemptReservationStore';
import { createSupabaseDailyNineComparisonRepository } from './supabaseDailyNineComparisonRepository';
import { isIssuanceBoundCompetitionEnabled } from './officialDailyCompetitionMode';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { readReleasedOfficialDailyEdition, readReleasedOfficialDailyTitle } from './serverOfficialDailyEditionCatalog';
import { DailyNineComparisonRequestError } from './dailyNineComparisonReadService';

type Request = {
  puzzleId: string;
  puzzleDate: string;
  browserKey: string;
} & ({ kind: 'at-bat'; pitchNumber: number } | { kind: 'completed' });

/** The caller has verified the edition-scoped browser cookie and scored-play gate.
 * Use the existing-only reservation boundary; comparison reads never start games. */
export async function readOfficialDailyComparison(request: Request) {
  const { puzzleId, puzzleDate, browserKey } = request;
  const db = createServerSupabaseClient();
  const now = new Date();
  const eligible = isIssuanceBoundCompetitionEnabled()
    ? (await readReleasedOfficialDailyEdition(db, puzzleId, puzzleDate, now))?.competitionMode === 'ranked'
    : await readReleasedOfficialDailyTitle(db, puzzleId, puzzleDate, now) !== null;
  if (!eligible) {
    throw new DailyNineComparisonRequestError('invalid_puzzle', 'Official Daily unavailable.');
  }
  const rulesetVersion = POINTS_V4_DAILY_RULESET_VERSION;
  const reservation = await createOfficialDailyAttemptReservationService({
    store: createSupabaseOfficialDailyAttemptReservationStore(db, 'existing'),
    now: () => now,
  }).reserve({ puzzleId, puzzleDate, rulesetVersion, browserKey });
  const comparison = createDailyNineComparisonService(createSupabaseDailyNineComparisonRepository(db));
  const key = { puzzleId, puzzleDate, puzzleNumber: getDailyPuzzleNumber(puzzleDate), rulesetVersion };
  const freshness = { sourceReadAt: now.toISOString(), cacheStatus: 'live' as const };
  if (request.kind === 'at-bat') {
    const { excludedResultId: _private, ...aggregate } = await comparison.getAtBat({
      ...key, pitchNumber: request.pitchNumber, excludedResultId: reservation.attemptId,
    });
    return { schemaVersion: DAILY_NINE_COMPARISON_API_SCHEMA_VERSION, kind: 'at-bat' as const,
      comparison: aggregate, freshness };
  }
  // The completion writer uses a different ID from the per-at-bat attempt ID.
  const { excludedResultId: _private, ...aggregate } = await comparison.getCompletedGames({
    ...key, excludedResultId: 'official-' + puzzleId + '-' + reservation.attemptId,
  });
  return { schemaVersion: DAILY_NINE_COMPARISON_API_SCHEMA_VERSION, kind: 'completed' as const,
    comparison: aggregate, freshness };
}
