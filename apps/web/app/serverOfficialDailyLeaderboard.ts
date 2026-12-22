import 'server-only';
import { getDailyPuzzleNumber } from '@initial-baseball/daily';
import { parseCompletionDisplayName } from '@initial-baseball/shared';
import { createOfficialDailyAttemptReservationService } from './officialDailyAttemptReservation';
import { createSupabaseOfficialDailyAttemptReservationStore } from './supabaseOfficialDailyAttemptReservationStore';
import { createSupabaseDailyNineLeaderboardRepository } from './supabaseDailyNineLeaderboardRepository';
import { formatLeaderboard, hasOwnLeaderboardEntry, type DailyNineLeaderboardView, type LeaderboardIdentity } from './dailyNineLeaderboardService';
import { automaticDailyLeaderboardCutover, dailyLeaderboardNamingPaused } from './dailyAnonymousLeaderboardPolicy';
import { isIssuanceBoundCompetitionEnabled } from './officialDailyCompetitionMode';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { readReleasedOfficialDailyEdition, readReleasedOfficialDailyTitle } from './serverOfficialDailyEditionCatalog';

type Request = { puzzleId: string; puzzleDate: string; browserKey: string }
  & ({ kind: 'read' } | { kind: 'submit'; displayName: unknown });
type Result = { ok: true; value: DailyNineLeaderboardView }
  | { ok: false; error: 'invalid_request' | 'not_eligible' | 'name_conflict' };

/** Only the exact-edition HTTPS route may supply a verified cookie identity.
 * No leaderboard request reserves an attempt or accepts a score or result ID. */
export async function readOrNameOfficialDailyLeaderboard(request: Request): Promise<Result> {
  const name = request.kind === 'submit' ? parseCompletionDisplayName(request.displayName) : null;
  if (name !== null && !name.ok) return { ok: false, error: 'invalid_request' };
  const { puzzleId, puzzleDate, browserKey } = request;
  const db = createServerSupabaseClient();
  const now = new Date();
  const eligible = isIssuanceBoundCompetitionEnabled()
    ? (await readReleasedOfficialDailyEdition(db, puzzleId, puzzleDate, now))?.competitionMode === 'ranked'
    : await readReleasedOfficialDailyTitle(db, puzzleId, puzzleDate, now) !== null;
  if (!eligible) {
    return { ok: false, error: 'not_eligible' };
  }
  const identity: LeaderboardIdentity = {
    puzzleId, puzzleDate, puzzleNumber: getDailyPuzzleNumber(puzzleDate), rulesetVersion: 'points-v4',
  };
  const reservation = await createOfficialDailyAttemptReservationService({
    store: createSupabaseOfficialDailyAttemptReservationStore(db, 'existing'), now: () => now,
  }).reserve({ puzzleId, puzzleDate, rulesetVersion: identity.rulesetVersion, browserKey });
  const submissionId = 'official-' + puzzleId + '-' + reservation.attemptId;
  const repository = createSupabaseDailyNineLeaderboardRepository(db);
  const completion = await repository.findCompletion(submissionId);
  if (completion !== null && (completion.submissionId !== submissionId
    || completion.puzzleId !== identity.puzzleId || completion.puzzleDate !== identity.puzzleDate
    || completion.puzzleNumber !== identity.puzzleNumber || completion.rulesetVersion !== identity.rulesetVersion)) {
    return { ok: false, error: 'not_eligible' };
  }
  const automatic = automaticDailyLeaderboardCutover(identity.puzzleDate) !== null;
  const namingPaused = dailyLeaderboardNamingPaused(identity.puzzleDate);
  if (request.kind === 'submit') {
    if (namingPaused || completion === null || name === null || !name.ok) return { ok: false, error: 'not_eligible' };
    if (automatic && !hasOwnLeaderboardEntry(await repository.read(identity, submissionId))) {
      return { ok: false, error: 'not_eligible' };
    }
    if (await repository.insertName(submissionId, name.displayName) === 'conflict') {
      return { ok: false, error: 'name_conflict' };
    }
  }
  // An active player can see the top ten without a completion; only the
  // authenticated exact first completion can retrieve its personal rank.
  return { ok: true, value: formatLeaderboard(await repository.read(identity, completion === null ? null : submissionId), automatic, namingPaused) };
}
