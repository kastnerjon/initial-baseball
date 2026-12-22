import 'server-only';
import { normalizeDailyTerminalAtBat } from '@initial-baseball/engine';
import type { DailyAtBatResult, DailyCompletedAtBat, DailyCompletedResult } from '@initial-baseball/shared';
import type { DailyProgressionClaims, DailyProgressionTokenCodec } from './dailyProgressionToken';
import type { DailyHintBundle, DailyRuntimePuzzle, DailyRuntimeService } from './dailyRuntimeContracts';
import { createDailyRuntimeService, toPublicPuzzle } from './dailyRuntimeService';
import { createOriginalPrimaryAttemptProofCodec, type OriginalPrimaryAttemptProof } from './originalPrimaryAttemptProof';
import { isOriginalPrimaryPuzzleId } from './originalPrimaryReplayIdentity';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { verifyDailyAttemptTranscript } from './verifyDailyAttemptTranscript';
import { deriveDailyAttemptScorecard } from './deriveDailyAttemptScorecard';

type Scope = Readonly<{
  puzzleId: string;
  puzzleDate: string;
  puzzleNumber: number;
  browserKeyDigest: string;
  /** Verified server Auth identity, never a request-body value. */
  accountId: string | null;
}>;
export type OriginalPrimaryAttemptState = Readonly<{
  attemptId: string;
  puzzleId: string;
  puzzleDate: string;
  puzzleNumber: number;
  browserKeyDigest: string;
  startedAt: string;
  token: string | null;
  revision: number;
  terminalAtBats: DailyCompletedAtBat[];
  status: 'active' | 'completed';
  accountBound: boolean;
  accountId: string | null;
  verifiedRevision: number | null;
}>;

/**
 * Private transactional boundary. The adapter must enforce exact frozen
 * snapshot admission, one reservation per browser+puzzle, and same-account
 * authorization under the row lock. initialize must never bind an account.
 * advance must compare the expected token AND revision, bind only on the
 * winning active transition, and commit the immutable AB prefix, completion
 * and private result/account link in one transaction. No retry may bind.
 * Nothing may be read or written by a browser role.
 */
export type OriginalPrimaryAttemptStore = {
  reserve: (scope: Scope) => Promise<OriginalPrimaryAttemptState>;
  read: (scope: Scope) => Promise<OriginalPrimaryAttemptState | null>;
  initialize: (input: { scope: Scope; attemptId: string; initialToken: string }) =>
    Promise<OriginalPrimaryAttemptState>;
  advance: (input: {
    scope: Scope; attemptId: string; expectedToken: string; expectedRevision: number;
    nextToken: string; terminalAtBats: DailyCompletedAtBat[]; atBats: DailyAtBatResult[];
    completion: DailyCompletedResult | null;
  }) => Promise<OriginalPrimaryAttemptState>;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const authUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const digest = /^[0-9a-f]{64}$/;
const fail = (): never => { throw new Error('Original Primary attempt unavailable.'); };
const acceptsStatus = (status: DailyRuntimePuzzle['status']) => status === 'scheduled' || status === 'published';

function sameFacts(a: DailyCompletedAtBat[], b: DailyCompletedAtBat[]) {
  return a.length === b.length && a.every((x, i) => {
    const y = b[i];
    return y !== undefined && x.pitchNumber === y.pitchNumber && x.initials === y.initials
      && x.outcome === y.outcome && x.hintsRevealed === y.hintsRevealed
      && x.wrongGuesses === y.wrongGuesses && x.resolution === y.resolution;
  });
}
function sameIdentity(a: OriginalPrimaryAttemptProof, b: OriginalPrimaryAttemptProof) {
  return a.attemptId === b.attemptId && a.puzzleId === b.puzzleId && a.puzzleDate === b.puzzleDate
    && a.rulesetVersion === b.rulesetVersion && a.startedAt === b.startedAt;
}
function sameStage(saved: OriginalPrimaryAttemptProof, incoming: OriginalPrimaryAttemptProof,
  a: DailyProgressionClaims, b: DailyProgressionClaims) {
  return sameIdentity(saved, incoming) && sameFacts(saved.atBats, incoming.atBats)
    && !a.completed && !b.completed && a.pitchNumber === b.pitchNumber
    && a.strikeCount === b.strikeCount && a.outCount === b.outCount && b.revealCount >= a.revealCount;
}

/**
 * Source-only request-scoped gameplay coordinator. Its sole puzzle input MUST
 * come from the authoritative prepared/marked original reader, never a
 * public payload or a caller-supplied ID alone. No public routes are connected.
 * Existing named editions, legacy saves/outbox and replay remain unchanged.
 */
export function createOriginalPrimaryAttemptGame(input: {
  frozenPuzzle: DailyRuntimePuzzle;
  browserKeyDigest: string;
  verifiedAccountId: string | null;
  progressionTokens: DailyProgressionTokenCodec;
  secret: string;
  legacyVerificationSecrets?: readonly string[];
  now: () => Date;
  store: OriginalPrimaryAttemptStore;
  resolveLegacyPlayerId: NonNullable<Parameters<typeof createDailyRuntimeService>[0]['resolveLegacyPlayerId']>;
  getCanonicalReveal: NonNullable<Parameters<typeof createDailyRuntimeService>[0]['getCanonicalReveal']>;
}) {
  const frozen = input.frozenPuzzle;
  const date = frozen.puzzleDate;
  if (frozen.originalPrimarySealed !== true || !acceptsStatus(frozen.status)
    || !isOriginalPrimaryPuzzleId(date, frozen.id) || frozen.pitches.length !== 9
    || frozen.pitches.some((p, i) => p.pitchNumber !== i + 1)
    || !Number.isSafeInteger(frozen.puzzleNumber) || frozen.puzzleNumber <= 0
    || !digest.test(input.browserKeyDigest)
    || (input.verifiedAccountId !== null && !authUuid.test(input.verifiedAccountId))) fail();
  const scope: Scope = { puzzleId: frozen.id, puzzleDate: date, puzzleNumber: frozen.puzzleNumber,
    browserKeyDigest: input.browserKeyDigest, accountId: input.verifiedAccountId };
  const puzzle = toPublicPuzzle(frozen);
  const proofs = createOriginalPrimaryAttemptProofCodec(input.secret, input.legacyVerificationSecrets);
  const base = createDailyRuntimeService({
    createPuzzle: d => d === date ? frozen : fail(),
    progressionTokens: input.progressionTokens,
    resolveLegacyPlayerId: input.resolveLegacyPlayerId,
    getCanonicalReveal: input.getCanonicalReveal,
  });

  function verify(proof: OriginalPrimaryAttemptProof) {
    return verifyDailyAttemptTranscript(proof, input.progressionTokens, puzzle, scope.puzzleId, acceptsStatus);
  }
  function checked(state: OriginalPrimaryAttemptState) {
    const startedAt = Date.parse(state.startedAt);
    const now = input.now().getTime();
    if (state.puzzleId !== scope.puzzleId || state.puzzleDate !== date || state.puzzleNumber !== scope.puzzleNumber
      || state.browserKeyDigest !== scope.browserKeyDigest || !uuid.test(state.attemptId)
      || !Number.isFinite(startedAt) || !Number.isFinite(now) || startedAt > now + 60_000
      || getPacificDailyDateString(new Date(startedAt)) !== date
      || !Number.isSafeInteger(state.revision) || state.revision < 0 || state.revision > 27
      || (state.status !== 'active' && state.status !== 'completed')
      || typeof state.accountBound !== 'boolean'
      || (state.accountId !== null && (!state.accountBound || state.accountId !== scope.accountId
        || state.verifiedRevision !== state.revision))
      || (state.accountId === null && state.verifiedRevision !== null)) return fail();
    if (state.token === null) {
      if (state.status !== 'active' || state.revision !== 0 || state.terminalAtBats.length !== 0 || state.accountBound) return fail();
      return { state, proof: null, claims: null };
    }
    const proof = proofs.verify(state.token);
    if (proof.attemptId !== state.attemptId || proof.startedAt !== startedAt
      || !sameFacts(state.terminalAtBats, proof.atBats)) return fail();
    const claims = verify(proof);
    if (claims.completed !== (state.status === 'completed')) return fail();
    return { state, proof, claims };
  }
  async function current(token: string) {
    const proof = proofs.verify(token);
    const claims = verify(proof);
    const row = await input.store.read(scope);
    if (!row) return fail();
    const saved = checked(row);
    if (!saved.proof || !saved.claims || !sameIdentity(saved.proof, proof)) return fail();
    return { proof, claims, state: saved.state, savedProof: saved.proof, savedClaims: saved.claims };
  }
  function bundle(value: DailyHintBundle, proof: OriginalPrimaryAttemptProof): DailyHintBundle {
    return { ...value, checkpoints: value.checkpoints.map(point => ({
      ...point, progressionToken: proofs.sign({ ...proof, progressionToken: point.progressionToken }),
    })) };
  }
  function scorecard(proof: OriginalPrimaryAttemptProof, completed: boolean) {
    // Reserve this namespace in both legacy public ingestion endpoints before
    // any route/SQL activation. Both result IDs share the same server attempt ID.
    const id = `original-primary-${proof.attemptId}`;
    return deriveDailyAttemptScorecard(puzzle, proof, completed, id, id) ?? fail();
  }
  const runtime: DailyRuntimeService = {
    async getPublicPuzzle(d) { return d === date ? puzzle : fail(); },
    async getBootstrap(d, rulesetVersion) {
      if (d !== date || d !== getPacificDailyDateString(input.now())
        || (rulesetVersion !== undefined && rulesetVersion !== 'points-v4')) return fail();
      const row = checked(await input.store.reserve(scope));
      const boot = await base.getBootstrap(date, 'points-v4');
      const first: OriginalPrimaryAttemptProof = { version: 1, purpose: 'original-primary',
        attemptId: row.state.attemptId, puzzleId: scope.puzzleId, puzzleDate: date, rulesetVersion: 'points-v4',
        startedAt: Date.parse(row.state.startedAt), progressionToken: boot.progressionToken, atBats: [] };
      const saved = row.proof ? row : checked(await input.store.initialize({
        scope, attemptId: row.state.attemptId, initialToken: proofs.sign(first),
      }));
      if (!saved.proof || !saved.claims || saved.claims.completed || !sameIdentity(first, saved.proof)) return fail();
      const hints = await base.getHintBundle(saved.proof.progressionToken);
      return { ...boot, progressionToken: saved.state.token!, hintBundle: bundle(hints.hintBundle, saved.proof) };
    },
    async getHintBundle(token) {
      const v = await current(token);
      if (!sameStage(v.savedProof, v.proof, v.savedClaims, v.claims)) return fail();
      const hints = await base.getHintBundle(v.proof.progressionToken);
      return { hintBundle: bundle(hints.hintBundle, v.proof) };
    },
    async revealHint(token) {
      const v = await current(token);
      if (!sameStage(v.savedProof, v.proof, v.savedClaims, v.claims)) return fail();
      const hint = await base.revealHint(v.proof.progressionToken);
      return { ...hint, progressionToken: proofs.sign({ ...v.proof, progressionToken: hint.progressionToken }) };
    },
    async resolveAtBat(request) {
      const v = await current(request.progressionToken);
      if (v.claims.completed) return fail();
      const response = await base.resolveAtBat({ ...request, progressionToken: v.proof.progressionToken });
      const atBats = [...v.proof.atBats];
      if (response.result.kind !== 'incorrect') {
        const pitch = puzzle.pitches[v.claims.pitchNumber - 1];
        const fact: DailyCompletedAtBat = { pitchNumber: v.claims.pitchNumber, initials: pitch?.initials ?? '',
          outcome: response.result.outcome, hintsRevealed: response.result.revealedCount,
          wrongGuesses: v.claims.strikeCount + (response.result.kind === 'strikeout' && !request.giveUp ? 1 : 0),
          resolution: response.result.kind === 'correct' ? 'correct' : request.giveUp ? 'give_up' : 'strikeout' };
        if (!normalizeDailyTerminalAtBat(fact, pitch).ok) return fail();
        atBats.push(fact);
      }
      const next = { ...v.proof, progressionToken: response.progressionToken, atBats };
      const claims = verify(next);
      const nextToken = proofs.sign(next);
      if (sameStage(v.savedProof, v.proof, v.savedClaims, v.claims)) {
        const scores = scorecard(next, claims.completed);
        const winner = checked(await input.store.advance({
          scope, attemptId: v.state.attemptId, expectedToken: v.state.token!, expectedRevision: v.state.revision,
          nextToken, terminalAtBats: atBats, atBats: scores.atBats, completion: scores.completion,
        }));
        const expectedBound = v.state.accountBound || scope.accountId !== null;
        const expectedAccount = v.state.accountBound ? v.state.accountId : scope.accountId;
        if (winner.state.token !== nextToken || winner.state.revision !== v.state.revision + 1
          || winner.state.accountBound !== expectedBound || winner.state.accountId !== expectedAccount
          || !winner.proof || !sameIdentity(next, winner.proof)
          || !sameFacts(winner.state.terminalAtBats, atBats)) return fail();
      } else if (v.state.token !== nextToken || !sameFacts(v.state.terminalAtBats, atBats)) {
        return fail();
      }
      // Only disclose the resolution after the durable winner is established.
      // A response-loss retry never calls advance and cannot claim a guest result.
      return { ...response, progressionToken: nextToken,
        hintBundle: response.hintBundle ? bundle(response.hintBundle, next) : null };
    },
  };
  return {
    ...runtime,
    async readScorecard() {
      const row = await input.store.read(scope);
      if (!row) return null;
      const saved = checked(row);
      if (!saved.proof || !saved.claims) return null;
      const scores = scorecard(saved.proof, saved.claims.completed);
      const common = { puzzle, revision: row.revision, atBats: scores.atBats.map(x => x.atBat),
        comparisonResultId: 'original-primary-' + row.attemptId };
      if (saved.claims.completed) {
        if (!scores.completion) return fail();
        return { ...common, status: 'completed' as const, summary: scores.completion.summary };
      }
      const hints = await base.getHintBundle(saved.proof.progressionToken);
      return { ...common, status: 'active' as const, progressionToken: row.token!,
        strikeCount: saved.claims.strikeCount, hintBundle: bundle(hints.hintBundle, saved.proof) };
    },
  };
}
