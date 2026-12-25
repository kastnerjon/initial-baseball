import 'server-only';
import { normalizeDailyTerminalAtBat } from '@initial-baseball/engine';
import type { DailyCompletedAtBat } from '@initial-baseball/shared';
import type { DailyProgressionTokenCodec } from './dailyProgressionToken';
import type { DailyHintBundle, DailyResolutionRequest, DailyRuntimePuzzle } from './dailyRuntimeContracts';
import { createDailyRuntimeService, toPublicPuzzle } from './dailyRuntimeService';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { isOriginalPrimaryPuzzleId } from './originalPrimaryReplayIdentity';
import { createPrimaryDailyProofCodec, type PrimaryDailyAdmission, type PrimaryDailyProof } from './primaryDailyAttemptProof';

/** Unmounted server-only adapter: reuse one already-authorized frozen puzzle,
 * the existing scoring runtime and its bundled local hint checkpoints.
 * No Auth, database or transport dependency. No competitive admission or
 * persistent result authority is enabled by this module.
 */
export function createPrimaryDailySignedRuntime(input: {
  frozenPuzzle: DailyRuntimePuzzle;
  browserDigest: string;
  currentVerifiedAccount?: string | null;
  progressionTokens: DailyProgressionTokenCodec;
  secret: string;
  legacyVerificationSecrets?: readonly string[];
  now: () => Date;
  resolveLegacyPlayerId: NonNullable<Parameters<typeof createDailyRuntimeService>[0]['resolveLegacyPlayerId']>;
  getCanonicalReveal: NonNullable<Parameters<typeof createDailyRuntimeService>[0]['getCanonicalReveal']>;
}) {
  const frozen = input.frozenPuzzle;
  const date = frozen.puzzleDate;
  const fail = () => { throw new Error('Primary Daily signed progression unavailable.'); };
  if (frozen.originalPrimarySealed !== true || (frozen.status !== 'scheduled' && frozen.status !== 'published')
    || !isOriginalPrimaryPuzzleId(date, frozen.id) || frozen.pitches.length !== 9
    || frozen.pitches.some((pitch, i) => pitch.pitchNumber !== i + 1)
    || !Number.isSafeInteger(frozen.puzzleNumber) || frozen.puzzleNumber <= 0) return fail();
  const puzzle = toPublicPuzzle(frozen);
  const proofs = createPrimaryDailyProofCodec(input.secret, input.legacyVerificationSecrets);
  const base = createDailyRuntimeService({
    createPuzzle: requested => requested === date ? frozen : fail(),
    progressionTokens: input.progressionTokens,
    resolveLegacyPlayerId: input.resolveLegacyPlayerId,
    getCanonicalReveal: input.getCanonicalReveal,
  });

  function verifyTranscript(proof: PrimaryDailyProof) {
    const now = input.now().getTime();
    const claims = input.progressionTokens.verify(proof.progressionToken);
    if (!Number.isFinite(now) || proof.startedAt > now + 60_000
      || getPacificDailyDateString(new Date(proof.startedAt)) < date
      || proof.puzzleId !== puzzle.id || proof.puzzleDate !== date
      || claims.puzzleId !== proof.puzzleId || claims.puzzleDate !== proof.puzzleDate
      || claims.rulesetVersion !== proof.rulesetVersion
      || (!claims.completed && claims.pitchNumber !== proof.atBats.length + 1)
      || (claims.completed && (claims.pitchNumber !== 9 || proof.atBats.length !== 9))
      || claims.outCount !== Math.min(3, proof.atBats.filter(fact => fact.outcome === 'K').length)) return fail();
    for (const [i, fact] of proof.atBats.entries()) {
      if (!normalizeDailyTerminalAtBat(fact, puzzle.pitches[i]).ok) return fail();
    }
    return claims;
  }
  function verify(token: string) {
    const proof = proofs.verifyProgression(token, input.browserDigest, input.currentVerifiedAccount);
    return { proof, claims: verifyTranscript(proof) };
  }
  function bundle(value: DailyHintBundle, proof: PrimaryDailyProof): DailyHintBundle {
    return { ...value, checkpoints: value.checkpoints.map(point => ({
      ...point, progressionToken: proofs.sign({ ...proof, progressionToken: point.progressionToken }),
    })) };
  }
  async function resolveAtBat(request: DailyResolutionRequest) {
      const { proof, claims } = verify(request.progressionToken);
      if (claims.completed) return fail();
      const response = await base.resolveAtBat({ ...request, progressionToken: proof.progressionToken });
      const atBats = [...proof.atBats];
      if (response.result.kind !== 'incorrect') {
        const pitch = puzzle.pitches[claims.pitchNumber - 1];
        const fact: DailyCompletedAtBat = { pitchNumber: claims.pitchNumber, initials: pitch?.initials ?? '',
          outcome: response.result.outcome, hintsRevealed: response.result.revealedCount,
          wrongGuesses: claims.strikeCount + (response.result.kind === 'strikeout' && !request.giveUp ? 1 : 0),
          resolution: response.result.kind === 'correct' ? 'correct' : request.giveUp ? 'give_up' : 'strikeout' };
        if (!normalizeDailyTerminalAtBat(fact, pitch).ok) return fail();
        atBats.push(fact);
      }
      const next = { ...proof, progressionToken: response.progressionToken, atBats };
      verifyTranscript(next);
      return { ...response, progressionToken: proofs.sign(next),
        hintBundle: response.hintBundle ? bundle(response.hintBundle, next) : null };
  }

  return {
    /** Invoke only at an explicitly admitted start, never from a prefetch.
     * The outer admission service owns ranked archive/live policy and Auth.
     */
    async start(admission: { purpose: PrimaryDailyAdmission; verifiedAccountId: string | null }) {
      const now = input.now();
      if (!Number.isFinite(now.getTime()) || date > getPacificDailyDateString(now)
        || (input.currentVerifiedAccount !== undefined && input.currentVerifiedAccount !== admission.verifiedAccountId)) return fail();
      const boot = await base.getBootstrap(date, 'points-v4');
      const proof = proofs.mint({ puzzleId: puzzle.id, puzzleDate: date, purpose: admission.purpose,
        startedAt: now.getTime(), progressionToken: boot.progressionToken, browserDigest: input.browserDigest,
        verifiedAccountId: admission.verifiedAccountId });
      verifyTranscript(proof);
      return { ...boot, progressionToken: proofs.sign(proof), hintBundle: bundle(boot.hintBundle, proof) };
    },
    async getHintBundle(token: string) {
      const { proof, claims } = verify(token);
      if (claims.completed) return fail();
      const response = await base.getHintBundle(proof.progressionToken);
      return { hintBundle: bundle(response.hintBundle, proof) };
    },
    /** Only prior terminal at-bats authorize names during a canonical resume. */
    readResolvedNames(token: string): string[] {
      const { proof, claims } = verify(token);
      if (claims.completed || proof.checkpointed !== true) return fail();
      return proof.atBats.map((fact, index) => {
        const pitch = frozen.pitches[index];
        const name = pitch?.player.displayName || pitch?.player.fullName;
        if (!name || name.trim().length === 0 || name.length > 200 || pitch.pitchNumber !== fact.pitchNumber) return fail();
        return name;
      });
    },
    /** First actual guess/give-up, using the original server-issued bootstrap
     * checkpoint. Caller must already have verified the browser, current Auth,
     * immutable publication and protected cohort. No prefetch ownership claim.
     */
    async admitAndResolve(request: DailyResolutionRequest,
      admission: { purpose: PrimaryDailyAdmission; verifiedAccountId: string | null; checkpointed?: true }) {
      const now = input.now();
      const claims = input.progressionTokens.verify(request.progressionToken);
      if (!Number.isFinite(now.getTime()) || date > getPacificDailyDateString(now)
        || input.currentVerifiedAccount === undefined
        || input.currentVerifiedAccount !== admission.verifiedAccountId
        || claims.puzzleId !== puzzle.id || claims.puzzleDate !== date
        || claims.rulesetVersion !== 'points-v4' || claims.pitchNumber !== 1
        || claims.strikeCount !== 0 || claims.outCount !== 0 || claims.completed) return fail();
      const proof = proofs.mint({ puzzleId: puzzle.id, puzzleDate: date, purpose: admission.purpose,
        startedAt: now.getTime(), progressionToken: request.progressionToken, browserDigest: input.browserDigest,
        ...(admission.checkpointed ? { checkpointed: true as const } : {}),
        verifiedAccountId: admission.verifiedAccountId });
      verifyTranscript(proof);
      return resolveAtBat({ ...request, progressionToken: proofs.sign(proof) });
    },
    resolveAtBat,
    /** Only authenticated evidence, not result admission. A later transaction
     * must enforce age/purpose, idempotency, unique eligibility and cutover.
     */
    verifyCompleted(token: string, verifiedAccountId: string | null) {
      const proof = proofs.verify(token);
      if (!verifyTranscript(proof).completed) return fail();
      const accountId = proofs.verifyCompletionOwner(token, input.browserDigest, verifiedAccountId);
      return { proof, accountId, puzzle, browserDigest: input.browserDigest };
    },
  };
}
