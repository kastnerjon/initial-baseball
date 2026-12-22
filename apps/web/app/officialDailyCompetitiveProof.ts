import 'server-only';
import { createDailyAttemptProofCodec, type DailyAttemptProof } from './dailyAttemptProofCodec';

/** An authenticated transcript is evidence of origin, not replay protection. */
export type OfficialDailyCompetitiveProof = DailyAttemptProof<'live'>;
const ID = /^daily-ed-v1-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export class OfficialDailyCompetitiveProofError extends Error {}

/** Retain the exact existing named-edition wire format and acceptance domain. */
export function createOfficialDailyCompetitiveProofCodec(
  secret: string, legacyVerificationSecrets: readonly string[] = [],
) {
  return createDailyAttemptProofCodec<'live'>(secret, legacyVerificationSecrets, {
    prefix: 'official-daily-competitive-proof-v1', purpose: 'live',
    acceptsPuzzleId: (_date, id) => ID.test(id),
    invalid: () => new OfficialDailyCompetitiveProofError('Invalid official Daily competitive proof.'),
  });
}
