import 'server-only';
import { createDailyProgressionTokenCodec } from './dailyProgressionToken';
import { createPrimaryDailyProofCodec, PrimaryDailyProofError,
  type PrimaryAccountCheckpointKey } from './primaryDailyAttemptProof';

const invalid = () => new PrimaryDailyProofError('Primary account checkpoint conflict.');

/**
 * Source-only checkpoint adapter. A caller must supply the authoritative
 * persisted token/key from a verified account lookup, not an arbitrary token
 * received from a client. Exact stored revision/token CAS remains mandatory
 * when committing a successor. This codec alone is not a persistence or
 * admission authority and is deliberately not mounted in HTTP.
 */
export function createPrimaryDailyAccountCheckpointCodec(secret: string, legacySecrets: readonly string[] = []) {
  const proofs = createPrimaryDailyProofCodec(secret, legacySecrets);
  const progression = createDailyProgressionTokenCodec(secret, 9, legacySecrets);
  function inspect(token: string, key: PrimaryAccountCheckpointKey) {
    const proof = proofs.verifyAccountCheckpoint(token, key);
    const claims = progression.verify(proof.progressionToken);
    if (claims.puzzleId !== proof.puzzleId || claims.puzzleDate !== proof.puzzleDate
      || claims.rulesetVersion !== proof.rulesetVersion
      || (claims.completed ? proof.atBats.length !== 9 || claims.pitchNumber !== 9
        : claims.pitchNumber !== proof.atBats.length + 1)
      || claims.outCount !== Math.min(3, proof.atBats.filter(fact => fact.outcome === 'K').length)) throw invalid();
    return { proof, claims };
  }

  return {
    inspect,
    /** Fresh verified Auth and exact checkpoint lookup precede this call.
     * No other browser's nonce or raw account ID is emitted. Terminal
     * checkpoints require separate receipt recovery, not gameplay rebind. */
    resume(storedToken: string, key: PrimaryAccountCheckpointKey, browserDigest: string) {
      const saved = inspect(storedToken, key);
      if (saved.claims.completed) throw invalid();
      return proofs.rebindActiveAccountCheckpoint(storedToken, key, browserDigest);
    },
    /** Only locally signed reveal-depth checkpoints may be ahead of the
     * canonical saved state without a server action. Equal pitch/strikes
     * alone are insufficient: prior terminal facts and attempt identity must
     * match, and a different or lower hint depth may not erase prior progress.
     * The existing runtime validates the actual guess and frozen puzzle. */
    assertCanAdvance(storedToken: string, requestedToken: string, key: PrimaryAccountCheckpointKey,
      browserDigest: string) {
      const saved = inspect(storedToken, key);
      const incoming = inspect(requestedToken, key);
      proofs.verifyProgression(requestedToken, browserDigest, key.verifiedAccountId);
      if (saved.claims.completed || incoming.claims.completed
        || saved.proof.startedAt !== incoming.proof.startedAt
        || JSON.stringify(saved.proof.atBats) !== JSON.stringify(incoming.proof.atBats)
        || saved.claims.pitchNumber !== incoming.claims.pitchNumber
        || saved.claims.strikeCount !== incoming.claims.strikeCount
        || saved.claims.outCount !== incoming.claims.outCount
        || saved.claims.revealCount > incoming.claims.revealCount) throw invalid();
    },
  };
}
