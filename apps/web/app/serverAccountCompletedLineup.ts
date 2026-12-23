import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { decodeAccountGameResult, type AccountGameResult, type AccountCompletedDetails } from './accountGameResultsContract';
import { decodeCustomCompetitiveSnapshot } from './customCompetitiveSnapshot';

function namesFor(result: AccountGameResult, pitches: readonly { pitchNumber: number; initials: string; name: string | null }[]) {
  if (pitches.length !== result.lineupLength || pitches.some((pitch, index) =>
    pitch.pitchNumber !== index + 1 || pitch.initials !== result.atBats[index]?.initials
    || typeof pitch.name !== 'string' || !pitch.name.trim() || pitch.name.length > 200)) return null;
  return pitches.map(pitch => pitch.name!);
}

/** Server-only projection after exact, verified owner lookup. Never accepts a
 * client-selected receipt or returns future clues, canonical IDs or credentials.
 * Read-only frozen publication lookup; never releases or regenerates a puzzle. */
export async function readAccountCompletedDetails(db: SupabaseClient, verifiedAccountId: string,
  verifiedResult: AccountGameResult): Promise<AccountCompletedDetails> {
  const result = decodeAccountGameResult(verifiedResult);
  if (!result) return { resolvedNames: null, customSnapshot: null };
  let resolvedNames: readonly string[] | null = null;
  let customSnapshot: AccountCompletedDetails['customSnapshot'] = null;
  try {
    if (result.lineupDate !== null) {
      const { readMarkedOriginalPrimary } = await import('./serverAuthoritativeOriginalPrimary');
      const puzzle = await readMarkedOriginalPrimary(db, result.lineupDate, result.lineupId);
      if (puzzle && puzzle.id === result.lineupId && puzzle.puzzleDate === result.lineupDate
        && puzzle.puzzleNumber === result.lineupNumber && result.strikeLimit === 3) {
        resolvedNames = namesFor(result, puzzle.pitches.map(pitch => ({
          pitchNumber: pitch.pitchNumber, initials: pitch.player.initials,
          name: pitch.player.displayName || pitch.player.fullName,
        })));
      }
    } else {
      const [{ createSupabaseCustomLineupV2IssuedReader }, { getCanonicalDailyPlayer }] = await Promise.all([
        import('./supabaseCustomLineupV2IssuedReader'), import('./canonicalDailyPlayerLookup'),
      ]);
      const challenge = await createSupabaseCustomLineupV2IssuedReader(db).getById(result.lineupId);
      if (challenge && challenge.puzzleId === result.lineupId && challenge.strikeLimit === result.strikeLimit
        && challenge.canonicalPlayerIds.length === result.lineupLength) {
        resolvedNames = namesFor(result, challenge.clueSnapshot.pitches.map((pitch, index) => {
          const player = getCanonicalDailyPlayer(challenge.canonicalPlayerIds[index]!);
          return { pitchNumber: pitch.pitchNumber, initials: pitch.initials,
            name: player ? player.displayName || player.fullName : null };
        }));
      }
    }
  } catch { /* Keep verified score visible; never reopen gameplay on optional reveal failure. */ }
  if (result.lineupDate === null && result.populationAdmitted
    && process.env.CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED === 'true') {
    try {
      const response = await db.rpc('read_account_custom_completed_snapshot_v1', {
        p_account_id: verifiedAccountId, p_challenge_id: result.lineupId, p_submission_id: result.resultKey.slice('custom_v2:'.length),
      });
      if (!response.error && response.data !== null) {
        const snapshot = decodeCustomCompetitiveSnapshot(response.data);
        if (snapshot.atBatCount === result.lineupLength && snapshot.ownPoints === result.points) customSnapshot = snapshot;
      }
    } catch { /* Rank unavailable is not permission to read a different attempt. */ }
  }
  return { resolvedNames, customSnapshot };
}
