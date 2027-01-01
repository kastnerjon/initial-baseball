import 'server-only';
import { RetiredCustomLineup } from './serverCustomLineupRetirement';
import { randomUUID } from 'node:crypto';
import { validateCustomLineupPuzzleId } from '@initial-baseball/daily';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CustomNineAttemptRepositoryError, decodeCustomLineupV2AttemptRow,
  normalizeCustomNineAttemptFacts,
  requireCustomNineProgressionToken, isCustomAccountUuid, type CustomNineAttemptState,
  type CustomResultAccountProvenance,
} from './customNineAttemptRowCodec';

const TABLE = 'custom_nine_attempt_states';
const COLUMNS = [
  'challenge_id', 'browser_key_digest', 'attempt_id', 'revision',
  'current_progression_token', 'terminal_at_bats', 'status',
  'created_at', 'updated_at', 'completed_at', 'creator_seen',
].join(',');
export const SCOPED_ATTEMPT_COLUMNS = COLUMNS + ',result_account_bound,result_account_id,result_account_verified_revision';

export type CustomLineupV2ReservationKey = Readonly<{ challengeId: string; browserKeyDigest: string }>;

function requireKey(key: CustomLineupV2ReservationKey): void {
  try { validateCustomLineupPuzzleId(key.challengeId); }
  catch { throw invalid(); }
  if (!/^[0-9a-f]{64}$/.test(key.browserKeyDigest)) throw invalid();
}
function invalid() {
  return new CustomNineAttemptRepositoryError('invalid-row', 'Invalid private Custom v2 attempt.');
}
function failure() {
  return new CustomNineAttemptRepositoryError('query', 'Private Custom v2 attempt query failed.');
}
async function query<T>(perform: () => PromiseLike<T>): Promise<T> {
  try { return await perform(); } catch { throw failure(); }
}

/** Monotone creator provenance update; the database trigger forbids clearing true.
 * Missing attempts and database-suppressed foreign-account marks are harmless.
 * The provenance trigger checks the issued creator against the locked bound
 * attempt, including old/default-off callers; never pre-read then mark.
 */
export async function markCustomLineupV2CreatorSeen(
  client: SupabaseClient, key: CustomLineupV2ReservationKey,
): Promise<void> {
  requireKey(key);
  const result = await query(() => client.from(TABLE).update({ creator_seen: true })
    .eq('challenge_id', key.challengeId)
    .eq('browser_key_digest', key.browserKeyDigest)
    .select('creator_seen').maybeSingle());
  if (result.error !== null || (result.data !== null && result.data.creator_seen !== true)) {
    throw failure();
  }
}

/** Each accepted action and each newly committed local hint count once.
 * Only the signed-transition service may supply a nonzero hint delta. */
function revisionAfterAction(priorRevision: number, additionalHints: number): number {
  if (!Number.isInteger(additionalHints) || additionalHints < 0 || additionalHints > 4
    || priorRevision > Number.MAX_SAFE_INTEGER - 1 - additionalHints) throw invalid();
  return priorRevision + 1 + additionalHints;
}

/** Undefined is the default-off/legacy path; null is a verified guest context.
 * An account UUID comes only from the request-scoped server Auth adapter. */
export type CustomResultAccountScope = string | null | undefined;
function provenanceColumns(account: CustomResultAccountProvenance) {
  return {
    result_account_bound: account.bound,
    result_account_id: account.id,
    result_account_verified_revision: account.verifiedRevision,
  };
}

/** Immutable-N v2 reservation only. No v1 nine-only CAS completion method is exposed. */
export function createSupabaseCustomLineupV2ReservationRepository(
  client: SupabaseClient, immutableAtBatCount: number, cap: 1 | 2 | 3 = 3,
  accountScope?: CustomResultAccountScope,
) {
  if (!Number.isInteger(immutableAtBatCount) || immutableAtBatCount < 1 || immutableAtBatCount > 10
    || (cap !== 1 && cap !== 2 && cap !== 3)) {
    throw invalid();
  }
  const scoped = accountScope !== undefined;
  if (typeof accountScope === 'string' && !isCustomAccountUuid(accountScope)) throw invalid();
  const columns = scoped ? SCOPED_ATTEMPT_COLUMNS : COLUMNS;
  function decode(row: unknown, key: CustomLineupV2ReservationKey): CustomNineAttemptState {
    const saved = decodeCustomLineupV2AttemptRow(row, immutableAtBatCount, cap);
    if (saved.challengeId !== key.challengeId || saved.browserKeyDigest !== key.browserKeyDigest
      || scoped !== (saved.resultAccount !== undefined)) {
      throw invalid();
    }
    return saved;
  }
  function canAdvance(state: CustomNineAttemptState): boolean {
    const provenance = state.resultAccount;
    return !scoped || !provenance?.bound || (provenance.id !== null && provenance.id === accountScope);
  }
  function nextProvenance(state: CustomNineAttemptState, revision: number): CustomResultAccountProvenance | undefined {
    if (!scoped) return undefined;
    const prior = state.resultAccount;
    if (!prior) throw invalid();
    if (prior.bound && prior.id === null) return prior;
    const id = prior.id ?? accountScope ?? null;
    return { bound: prior.bound || id !== null, id, verifiedRevision: id === null ? null : revision };
  }
  function matchesProvenance(state: CustomNineAttemptState, expected: CustomResultAccountProvenance | undefined) {
    return JSON.stringify(state.resultAccount) === JSON.stringify(expected);
  }
  async function getByKey(key: CustomLineupV2ReservationKey): Promise<CustomNineAttemptState | null> {
    requireKey(key);
    const result = await query(() => client.from(TABLE).select(columns)
      .eq('challenge_id', key.challengeId)
      .eq('browser_key_digest', key.browserKeyDigest).maybeSingle());
    if (result.error !== null) throw failure();
    if (result.data === null) return null;
    const saved = decode(result.data, key);
    return !canAdvance(saved) ? null : saved;
  }
  return {
    getByKey,
    /** Nonterminal CAS for one hint or wrong guess; optionally account for
     * server-verified local checkpoints committed with a wrong guess. */
    async advanceHint(expected: CustomNineAttemptState, successorToken: string,
      additionalHints = 0): Promise<
      | { status: 'advanced'; state: CustomNineAttemptState }
      | { status: 'conflict' }
    > {
      const prior = decode({
        challenge_id: expected.challengeId, browser_key_digest: expected.browserKeyDigest,
        attempt_id: expected.attemptId, revision: expected.revision,
        current_progression_token: expected.currentProgressionToken,
        terminal_at_bats: expected.terminalAtBats, status: expected.status,
        created_at: expected.createdAt, updated_at: expected.updatedAt,
        completed_at: expected.completedAt, creator_seen: expected.creatorSeen === true,
        ...(expected.resultAccount ? provenanceColumns(expected.resultAccount) : {}),
      }, { challengeId: expected.challengeId, browserKeyDigest: expected.browserKeyDigest });
      if (prior.creatorSeen === true || !canAdvance(prior)) return { status: 'conflict' };
      const nextRevision = revisionAfterAction(prior.revision, additionalHints);
      if (prior.status !== 'active') throw invalid();
      requireCustomNineProgressionToken(successorToken);
      if (successorToken === prior.currentProgressionToken) throw invalid();
      const provenance = nextProvenance(prior, nextRevision);
      const result = await query(() => {
        let update = client.from(TABLE).update({
        ...(provenance ? provenanceColumns(provenance) : {}),
        revision: nextRevision,
        current_progression_token: successorToken,
        updated_at: new Date().toISOString(),
      }).eq('challenge_id', prior.challengeId)
        .eq('browser_key_digest', prior.browserKeyDigest)
        .eq('attempt_id', prior.attemptId)
        .eq('revision', prior.revision)
        .eq('current_progression_token', prior.currentProgressionToken)
        .eq('status', 'active').eq('creator_seen', false);
        if (prior.resultAccount) {
          update = update.eq('result_account_bound', prior.resultAccount.bound);
          if (prior.resultAccount.id !== null) update = update.eq('result_account_id', prior.resultAccount.id);
        }
        return update.select(columns).maybeSingle();
      });
      if (result.error !== null) throw failure();
      if (result.data === null) return { status: 'conflict' };
      const next = decode(result.data, prior);
      if (!matchesProvenance(next, provenance)
        || next.attemptId !== prior.attemptId || next.revision !== nextRevision
        || next.currentProgressionToken !== successorToken || next.status !== 'active'
        || next.completedAt !== null
        || JSON.stringify(next.terminalAtBats) !== JSON.stringify(prior.terminalAtBats)) throw invalid();
      return { status: 'advanced', state: next };
    },
    /** Exact-N terminal CAS: every correct, issued-cap strikeout or give-up result must
     * win the same revision/token predicate as nonterminal guesses.
     */
    async advanceTerminal(
      expected: CustomNineAttemptState, successorToken: string,
      terminalAtBat: import('@initial-baseball/shared').DailyCompletedAtBat,
      additionalHints = 0,
    ): Promise<
      | { status: 'advanced'; state: CustomNineAttemptState }
      | { status: 'conflict' }
    > {
      const prior = decode({
        challenge_id: expected.challengeId, browser_key_digest: expected.browserKeyDigest,
        attempt_id: expected.attemptId, revision: expected.revision,
        current_progression_token: expected.currentProgressionToken,
        terminal_at_bats: expected.terminalAtBats, status: expected.status,
        created_at: expected.createdAt, updated_at: expected.updatedAt,
        completed_at: expected.completedAt, creator_seen: expected.creatorSeen === true,
        ...(expected.resultAccount ? provenanceColumns(expected.resultAccount) : {}),
      }, { challengeId: expected.challengeId, browserKeyDigest: expected.browserKeyDigest });
      if (prior.creatorSeen === true || !canAdvance(prior)) return { status: 'conflict' };
      const nextRevision = revisionAfterAction(prior.revision, additionalHints);
      if (prior.status !== 'active' || additionalHints > terminalAtBat.hintsRevealed) throw invalid();
      requireCustomNineProgressionToken(successorToken);
      if (successorToken === prior.currentProgressionToken) throw invalid();
      const facts = normalizeCustomNineAttemptFacts(
        [...prior.terminalAtBats, terminalAtBat], immutableAtBatCount, cap,
      );
      if (facts.length !== prior.terminalAtBats.length + 1) throw invalid();
      const completed = facts.length === immutableAtBatCount;
      const now = new Date().toISOString();
      const provenance = nextProvenance(prior, nextRevision);
      const result = await query(() => {
        let update = client.from(TABLE).update({
        ...(provenance ? provenanceColumns(provenance) : {}),
        revision: nextRevision,
        current_progression_token: successorToken,
        terminal_at_bats: facts,
        status: completed ? 'completed' : 'active',
        updated_at: now,
        completed_at: completed ? now : null,
      }).eq('challenge_id', prior.challengeId)
        .eq('browser_key_digest', prior.browserKeyDigest)
        .eq('attempt_id', prior.attemptId)
        .eq('revision', prior.revision)
        .eq('current_progression_token', prior.currentProgressionToken)
        .eq('status', 'active').eq('creator_seen', false);
        if (prior.resultAccount) {
          update = update.eq('result_account_bound', prior.resultAccount.bound);
          if (prior.resultAccount.id !== null) update = update.eq('result_account_id', prior.resultAccount.id);
        }
        return update.select(columns).maybeSingle();
      });
      if (result.error !== null) throw failure();
      if (result.data === null) return { status: 'conflict' };
      const next = decode(result.data, prior);
      if (!matchesProvenance(next, provenance)
        || next.attemptId !== prior.attemptId || next.revision !== nextRevision
        || next.currentProgressionToken !== successorToken
        || next.status !== (completed ? 'completed' : 'active')
        || (completed ? next.completedAt === null : next.completedAt !== null)
        || JSON.stringify(next.terminalAtBats) !== JSON.stringify(facts)) throw invalid();
      return { status: 'advanced', state: next };
    },
    async getOrCreate(key: CustomLineupV2ReservationKey, initialToken: string) {
      requireKey(key);
      requireCustomNineProgressionToken(initialToken);
      const attemptId = randomUUID();
      const provenance: CustomResultAccountProvenance | undefined = scoped
        ? { bound: accountScope !== null, id: accountScope ?? null,
          verifiedRevision: accountScope === null ? null : 0 }
        : undefined;
      const result = await query(() => client.from(TABLE).insert({
        ...(provenance ? provenanceColumns(provenance) : {}),
        challenge_id: key.challengeId, browser_key_digest: key.browserKeyDigest,
        attempt_id: attemptId, revision: 0, current_progression_token: initialToken,
        terminal_at_bats: [], status: 'active', completed_at: null,
      }).select(columns).single());
      if (result.error !== null) {
        if (result.error.code === 'PT410') throw new RetiredCustomLineup();
        if (result.error.code !== '23505') throw failure();
        const winner = await getByKey(key);
        if (winner === null) throw failure();
        return { status: 'existing' as const, state: winner };
      }
      const inserted = decode(result.data, key);
      if (!matchesProvenance(inserted, provenance)
        || inserted.attemptId !== attemptId || inserted.revision !== 0
        || inserted.currentProgressionToken !== initialToken
        || inserted.terminalAtBats.length !== 0 || inserted.status !== 'active') throw invalid();
      return { status: 'inserted' as const, state: inserted };
    },
  };
}
