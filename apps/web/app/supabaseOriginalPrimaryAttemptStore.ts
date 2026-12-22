import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { OriginalPrimaryAttemptState, OriginalPrimaryAttemptStore } from './originalPrimaryAttemptGame';
import { encodeDailyAtBatResultRow } from './supabaseDailyAtBatResultRowCodec';
import { encodeDailyCompletedResultRow } from './supabaseDailyCompletedResultRowCodec';

type Scope = Parameters<OriginalPrimaryAttemptStore['read']>[0];
const fail = (): never => { throw new Error('Private Original Primary store unavailable.'); };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function decode(value: unknown, scope: Scope): OriginalPrimaryAttemptState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail();
  const row = value as Record<string, unknown>;
  if (typeof row.attempt_id !== 'string' || !uuid.test(row.attempt_id)
    || row.puzzle_id !== scope.puzzleId || row.puzzle_date !== scope.puzzleDate
    || row.puzzle_number !== scope.puzzleNumber || row.browser_key_digest !== scope.browserKeyDigest
    || typeof row.started_at !== 'string' || !Number.isFinite(Date.parse(row.started_at))
    || typeof row.revision !== 'number' || !Number.isSafeInteger(row.revision) || row.revision < 0 || row.revision > 27
    || (row.current_progression_token !== null && (typeof row.current_progression_token !== 'string'
      || !row.current_progression_token.startsWith('original-primary-attempt-proof-v1.') || row.current_progression_token.length > 16384))
    || !Array.isArray(row.terminal_at_bats) || row.terminal_at_bats.length > 9
    || (row.status !== 'active' && row.status !== 'completed')
    || (row.status === 'completed') !== (row.terminal_at_bats.length === 9)
    || typeof row.account_bound !== 'boolean'
    || (row.account_id !== null && (typeof row.account_id !== 'string' || !uuid.test(row.account_id)
      || row.account_id !== scope.accountId || !row.account_bound || row.verified_revision !== row.revision))
    || (row.account_id === null && row.verified_revision !== null)) return fail();
  if (!row.terminal_at_bats.every((fact, i) => fact && typeof fact === 'object' &&
    fact.pitchNumber === i + 1 && typeof fact.initials === 'string' &&
    ['HR','3B','2B','1B','BB','K'].includes(fact.outcome) &&
    Number.isInteger(fact.hintsRevealed) && fact.hintsRevealed >= 0 && fact.hintsRevealed <= 4 &&
    Number.isInteger(fact.wrongGuesses) && fact.wrongGuesses >= 0 && fact.wrongGuesses <= 3 &&
    ['correct','strikeout','give_up'].includes(fact.resolution))) return fail();
  return {
    attemptId: row.attempt_id, puzzleId: scope.puzzleId, puzzleDate: scope.puzzleDate, puzzleNumber: scope.puzzleNumber,
    browserKeyDigest: scope.browserKeyDigest, startedAt: row.started_at, revision: row.revision,
    token: row.current_progression_token, terminalAtBats: row.terminal_at_bats,
    status: row.status, accountBound: row.account_bound, accountId: row.account_id,
    verifiedRevision: row.account_id === null ? null : row.revision,
  };
}

/** Private service adapter. The game coordinator must verify exact signed proofs
 * and compute scores; the SQL transaction owns the account/CAS/result winner. */
export function createSupabaseOriginalPrimaryAttemptStore(client: SupabaseClient): OriginalPrimaryAttemptStore {
  async function call(action: 'reserve' | 'read' | 'initialize' | 'advance', scope: Scope, args: Record<string, unknown> = {}) {
    let response;
    try {
      response = await client.rpc('original_primary_attempt_operation', {
        p_action: action, p_puzzle_id: scope.puzzleId, p_date: scope.puzzleDate, p_number: scope.puzzleNumber,
        p_browser_digest: scope.browserKeyDigest, p_account_id: scope.accountId, ...args,
      });
    } catch { return fail(); }
    if (response.error !== null) return fail();
    if (response.data === null && action === 'read') return null;
    return decode(response.data, scope);
  }
  return {
    async reserve(scope) { return await call('reserve', scope) ?? fail(); },
    async read(scope) { return call('read', scope); },
    async initialize(input) {
      return await call('initialize', input.scope, { p_attempt_id: input.attemptId, p_next_token: input.initialToken }) ?? fail();
    },
    async advance(input) {
      return await call('advance', input.scope, {
        p_attempt_id: input.attemptId, p_expected_revision: input.expectedRevision, p_expected_token: input.expectedToken,
        p_next_token: input.nextToken, p_facts: input.terminalAtBats, p_rows: input.atBats.map(encodeDailyAtBatResultRow),
        p_completion: input.completion ? encodeDailyCompletedResultRow(input.completion) : null,
      }) ?? fail();
    },
  };
}
