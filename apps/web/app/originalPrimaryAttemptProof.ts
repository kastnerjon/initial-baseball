import 'server-only';
import { createDailyAttemptProofCodec, type DailyAttemptProof } from './dailyAttemptProofCodec';
import { isOriginalPrimaryPuzzleId } from './originalPrimaryReplayIdentity';

export type OriginalPrimaryAttemptProof = DailyAttemptProof<'original-primary'>;
export class OriginalPrimaryAttemptProofError extends Error {}

/**
 * Source-only proof domain for sealed original Primary points-v4 attempts.
 * Shape and signature alone never authorize admission or account ownership:
 * the caller must verify the immutable snapshot, browser reservation, exact
 * transcript, verified Auth identity and the durable CAS winner.
 * No identity or raw browser credential is embedded in the public token.
 */
export function createOriginalPrimaryAttemptProofCodec(
  secret: string, legacyVerificationSecrets: readonly string[] = [],
) {
  return createDailyAttemptProofCodec<'original-primary'>(secret, legacyVerificationSecrets, {
    prefix: 'original-primary-attempt-proof-v1', purpose: 'original-primary',
    acceptsPuzzleId: isOriginalPrimaryPuzzleId,
    invalid: () => new OriginalPrimaryAttemptProofError('Invalid original Primary attempt proof.'),
  });
}
