import 'server-only';
import type { DailyPublicPuzzle } from '@initial-baseball/shared';
import type { OfficialDailyCompetitiveProof } from './officialDailyCompetitiveProof';
import { deriveDailyAttemptScorecard } from './deriveDailyAttemptScorecard';

/** Keep the existing named-edition persistence identity and validation. */
export function deriveOfficialDailyScorecard(
  puzzle: DailyPublicPuzzle, proof: OfficialDailyCompetitiveProof, completed: boolean,
) {
  return deriveDailyAttemptScorecard(puzzle, proof, completed, `official-${proof.puzzleId}-${proof.attemptId}`, proof.attemptId);
}
