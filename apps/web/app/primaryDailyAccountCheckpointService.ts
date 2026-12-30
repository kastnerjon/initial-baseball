import 'server-only';
import type { DailyCompletedAtBat } from '@initial-baseball/shared';
import type { DailyResolutionRequest } from './dailyRuntimeContracts';
import type { createPrimaryDailySignedRuntime } from './primaryDailySignedRuntime';
import { createPrimaryDailyAccountCheckpointCodec } from './primaryDailyAccountCheckpoint';
import { createPrimaryDailyProofCodec, PrimaryDailyProofError,
  type PrimaryAccountCheckpointKey, type PrimaryDailyAdmission } from './primaryDailyAttemptProof';

export type PrimaryAccountScope = Readonly<{
  verifiedAccountId: string; puzzleId: string; purpose: PrimaryDailyAdmission;
}>;
export type PrimaryAccountCheckpoint = Readonly<{
  key: PrimaryAccountCheckpointKey;
  startedAt: number;
  revision: number;
  progressionToken: string;
  terminalAtBats: unknown;
  terminalBrowserDigest: string | null;
}>;
export type PrimaryAccountCheckpointWrite = Readonly<{
  key: PrimaryAccountCheckpointKey;
  puzzleDate: string;
  startedAt: number;
  expectedRevision: number;
  expectedToken: string | null;
  nextToken: string;
  terminalAtBats: DailyCompletedAtBat[] | null;
  terminalBrowserDigest: string | null;
}>;
export type PrimaryAccountCheckpointStore = {
  read(scope: PrimaryAccountScope): Promise<PrimaryAccountCheckpoint | null>;
  advance(write: PrimaryAccountCheckpointWrite): Promise<
    { kind: 'committed'; revision: number } | { kind: 'conflict' | 'completed' | 'expired' }>;
};
type Runtime = Pick<ReturnType<typeof createPrimaryDailySignedRuntime>,
  'admitAndResolve' | 'resolveAtBat' | 'getHintBundle' | 'readResolvedNames'>;
export function primaryDailyAccountCheckpointsEnabled(env: Record<string, string | undefined> = process.env) {
  return env.PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED === 'true' && env.ACCOUNT_GAME_RESULTS_ENABLED === 'true';
}
const invalid = () => new PrimaryDailyProofError('Primary account checkpoint unavailable.');
const factKeys = ['pitchNumber','initials','outcome','hintsRevealed','wrongGuesses','resolution'] as const;
function sameFacts(raw: unknown, facts: DailyCompletedAtBat[]): boolean {
  return Array.isArray(raw) && raw.length === facts.length && raw.every((value, i) => {
    const fact = facts[i];
    return value && typeof value === 'object' && !Array.isArray(value)
      && Object.keys(value).length === factKeys.length && fact !== undefined
      && factKeys.every(key => value[key] === fact[key]);
  });
}

export const PRIMARY_PLAY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** Private coordinator. A verified session supplies scope;
 * the trusted runtime resolves an actual action using the exact frozen puzzle.
 * Only the CAS winner's response may reach the browser. Read failures throw;
 * never restart or silently fall back when canonical ownership is unknown.
 * No network request on Reveal Hint. */
export function createPrimaryDailyAccountCheckpointService(
  secret: string, store: PrimaryAccountCheckpointStore, legacySecrets: readonly string[] = [], now: () => number = Date.now,
) {
  const codec = createPrimaryDailyAccountCheckpointCodec(secret, legacySecrets);
  const proofs = createPrimaryDailyProofCodec(secret, legacySecrets);
  async function load(scope: PrimaryAccountScope) {
    const row = await store.read(scope);
    if (!row) return null;
    if (row.key.verifiedAccountId !== scope.verifiedAccountId || row.key.puzzleId !== scope.puzzleId
      || row.key.purpose !== scope.purpose || !Number.isSafeInteger(row.revision)
      || row.revision < 1 || row.revision > 27) throw invalid();
    const state = codec.inspect(row.progressionToken, row.key);
    if (state.proof.checkpointed !== true || state.proof.startedAt !== row.startedAt) throw invalid();
    if (state.claims.completed) {
      if (row.revision < 9 || row.terminalBrowserDigest === null
        || !sameFacts(row.terminalAtBats, state.proof.atBats)) throw invalid();
      proofs.verifyProgression(row.progressionToken, row.terminalBrowserDigest, scope.verifiedAccountId);
    } else if (row.terminalAtBats !== null || row.terminalBrowserDigest !== null) throw invalid();
    return { row, ...state };
  }
  const expired = (startedAt: number) => startedAt < now() - PRIMARY_PLAY_WINDOW_MS;
  return {
    async status(scope: PrimaryAccountScope) {
      const saved = await load(scope);
      return saved ? { kind: saved.claims.completed ? 'terminal' as const : expired(saved.row.startedAt) ? 'expired' as const : 'active' as const,
        attemptId: saved.row.key.attemptId, revision: saved.row.revision } : null;
    },
    /** Resume only the server-selected canonical attempt, without taking
     * ownership of any browser-local unsigned/legacy history. */
    async resume(scope: PrimaryAccountScope, browserDigest: string, runtime: Runtime) {
      const saved = await load(scope);
      if (!saved) return { kind: 'missing' as const };
      if (saved.claims.completed) return { kind: 'terminal' as const };
      if (expired(saved.row.startedAt)) return { kind: 'expired' as const };
      const token = codec.resume(saved.row.progressionToken, saved.row.key, browserDigest);
      const { hintBundle } = await runtime.getHintBundle(token);
      return { kind: 'active' as const, attemptId: saved.row.key.attemptId,
        revision: saved.row.revision, progressionToken: token, hintBundle,
        completedAtBats: saved.proof.atBats, strikeCount: saved.claims.strikeCount,
        resolvedNames: runtime.readResolvedNames(token) };
    },
    /** Internal terminal recovery for a fresh verified owner. These original
     * credentials are for the server's existing completion service ONLY and
     * must never be returned in an HTTP response or client storage. */
    async readTerminalForCompletion(scope: PrimaryAccountScope) {
      const saved = await load(scope);
      if (!saved || !saved.claims.completed || saved.row.terminalBrowserDigest === null) return null;
      return { progressionToken: saved.row.progressionToken, browserDigest: saved.row.terminalBrowserDigest,
        attemptId: saved.row.key.attemptId, revision: saved.row.revision };
    },
    async resolve(scope: PrimaryAccountScope, browserDigest: string, input: DailyResolutionRequest,
      runtime: Runtime | Promise<Runtime>, admissionsPaused = false) {
      const signed = input.progressionToken.startsWith('primary-daily-signed-attempt-v1.');
      // The frozen puzzle and the account checkpoint are independent reads.
      const [saved, readyRuntime] = await Promise.all([load(scope), runtime]);
      if (saved?.claims.completed) return { kind: 'completed' as const };
      if (saved && expired(saved.row.startedAt)) return { kind: 'expired' as const };
      if (!saved && signed) return { kind: proofs.verify(input.progressionToken).checkpointed === true
        ? 'conflict' as const : 'legacy' as const };
      if (saved && !signed) return { kind: 'conflict' as const };
      if (!saved && admissionsPaused) return { kind: 'paused' as const };
      if (saved) {
        try {
          codec.assertCanAdvance(saved.row.progressionToken, input.progressionToken, saved.row.key, browserDigest);
        } catch (error) {
          if (error instanceof PrimaryDailyProofError) return { kind: 'conflict' as const };
          throw error;
        }
      }
      const result = saved
        ? await readyRuntime.resolveAtBat(input)
        : await readyRuntime.admitAndResolve(input, { purpose: scope.purpose, verifiedAccountId: scope.verifiedAccountId, checkpointed: true });
      const nextProof = proofs.verifyProgression(result.progressionToken, browserDigest, scope.verifiedAccountId);
      const key = saved?.row.key ?? { ...scope, attemptId: nextProof.attemptId };
      const next = codec.inspect(result.progressionToken, key);
      if (next.proof.checkpointed !== true || (saved && next.proof.startedAt !== saved.row.startedAt)) throw invalid();
      const write: PrimaryAccountCheckpointWrite = {
        key, puzzleDate: next.proof.puzzleDate, startedAt: next.proof.startedAt,
        expectedRevision: saved?.row.revision ?? 0,
        expectedToken: saved?.row.progressionToken ?? null,
        nextToken: result.progressionToken,
        terminalAtBats: next.claims.completed ? next.proof.atBats : null,
        terminalBrowserDigest: next.claims.completed ? browserDigest : null,
      };
      const committed = await store.advance(write);
      if (committed.kind !== 'committed') return { kind: committed.kind };
      if (committed.revision !== write.expectedRevision + 1) throw invalid();
      return { kind: 'committed' as const, revision: committed.revision, result };
    },
  };
}
