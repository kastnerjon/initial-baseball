import 'server-only';
import type { DailyPublicPuzzle } from '@initial-baseball/shared';
import type { DailyProgressionTokenCodec } from './dailyProgressionToken';
import type { OfficialDailyCompetitiveProof } from './officialDailyCompetitiveProof';
import { verifyDailyAttemptTranscript } from './verifyDailyAttemptTranscript';

/** Named-edition admission remains restricted to published exact-ID puzzles. */
export function verifyOfficialDailyCompetitiveTranscript(
  proof: OfficialDailyCompetitiveProof,
  tokens: DailyProgressionTokenCodec,
  puzzle: DailyPublicPuzzle,
  expectedPuzzleId: string,
) {
  return verifyDailyAttemptTranscript(proof, tokens, puzzle, expectedPuzzleId, status => status === 'published');
}
