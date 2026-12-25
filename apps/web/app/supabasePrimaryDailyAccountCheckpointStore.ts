import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PrimaryAccountCheckpoint, PrimaryAccountCheckpointStore, PrimaryAccountScope } from './primaryDailyAccountCheckpointService';
import { isOriginalPrimaryPuzzleId } from './originalPrimaryReplayIdentity';

const TABLE = 'primary_daily_account_checkpoints';
const COLUMNS = 'attempt_id,account_id,puzzle_id,puzzle_date,ruleset_version,purpose,started_at,revision,progression_token,terminal_at_bats,terminal_browser_digest';
const ACCOUNT = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const ATTEMPT = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const TOKEN = /^primary-daily-signed-attempt-v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const fail = () => new Error('Primary account checkpoint store unavailable.');
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function validScope(scope: PrimaryAccountScope) {
  const date = scope.puzzleId.slice(6,16);
  return ACCOUNT.test(scope.verifiedAccountId) && isOriginalPrimaryPuzzleId(date, scope.puzzleId)
    && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date+'T00:00:00Z'))
    && new Date(date+'T00:00:00Z').toISOString().slice(0,10) === date
    && (scope.purpose === 'ranked' || scope.purpose === 'practice');
}
function decode(value: unknown, scope: PrimaryAccountScope): PrimaryAccountCheckpoint {
  if (!record(value) || value.account_id !== scope.verifiedAccountId
    || value.puzzle_id !== scope.puzzleId || value.puzzle_date !== scope.puzzleId.slice(6,16)
    || value.ruleset_version !== 'points-v4' || value.purpose !== scope.purpose
    || typeof value.attempt_id !== 'string' || !ATTEMPT.test(value.attempt_id)
    || typeof value.started_at !== 'string' || !Number.isFinite(Date.parse(value.started_at))
    || typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision)
    || value.revision < 1 || value.revision > 27
    || typeof value.progression_token !== 'string' || value.progression_token.length > 4096
    || !TOKEN.test(value.progression_token)) throw fail();
  const digest = value.terminal_browser_digest;
  if (digest === null ? value.terminal_at_bats !== null
    : typeof digest !== 'string' || !DIGEST.test(digest) || !Array.isArray(value.terminal_at_bats)
      || value.terminal_at_bats.length !== 9) throw fail();
  return { key: { ...scope, attemptId: value.attempt_id }, startedAt: Date.parse(value.started_at),
    revision: value.revision, progressionToken: value.progression_token,
    terminalAtBats: value.terminal_at_bats, terminalBrowserDigest: digest as string | null };
}

/** Read both server-side inputs for one verified account action. */
export async function readQADailyGuessContext(
  client: Pick<SupabaseClient, 'rpc'>, scope: PrimaryAccountScope,
) {
  if (!validScope(scope)) throw fail();
  const { data, error } = await client.rpc('read_qa_daily_guess_context', {
    p_date: scope.puzzleId.slice(6, 16), p_puzzle_id: scope.puzzleId,
    p_account_id: scope.verifiedAccountId, p_purpose: scope.purpose,
  });
  if (error || !record(data) || !record(data.publication)) throw fail();
  return {
    publication: data.publication,
    checkpoint: data.checkpoint === null ? null : decode(data.checkpoint, scope),
  };
}

/** Service-role-only repository. Account identity is already verified on the
 * server; neither the table nor RPC is a browser-accessible authority. */
export function createSupabasePrimaryDailyAccountCheckpointStore(
  client: Pick<SupabaseClient, 'from' | 'rpc'>,
): PrimaryAccountCheckpointStore {
  return {
    async read(scope) {
      if (!validScope(scope)) throw fail();
      const { data, error } = await client.from(TABLE).select(COLUMNS)
        .eq('account_id',scope.verifiedAccountId).eq('puzzle_id',scope.puzzleId)
        .eq('ruleset_version','points-v4').eq('purpose',scope.purpose).maybeSingle();
      if (error) throw fail();
      return data === null ? null : decode(data, scope);
    },
    async advance(write) {
      if (!validScope(write.key) || !ATTEMPT.test(write.key.attemptId)
        || write.puzzleDate !== write.key.puzzleId.slice(6,16)
        || !Number.isSafeInteger(write.startedAt) || !Number.isSafeInteger(write.expectedRevision)
        || write.expectedRevision < 0 || write.expectedRevision > 26
        || (write.expectedRevision === 0 ? write.expectedToken !== null
          : typeof write.expectedToken !== 'string' || !TOKEN.test(write.expectedToken) || write.expectedToken.length > 4096)
        || !TOKEN.test(write.nextToken) || write.nextToken.length > 4096
        || (write.terminalAtBats === null) !== (write.terminalBrowserDigest === null)) throw fail();
      const { data, error } = await client.rpc('advance_primary_daily_account_checkpoint', {
        p_account_id: write.key.verifiedAccountId, p_puzzle_id: write.key.puzzleId,
        p_puzzle_date: write.puzzleDate, p_purpose: write.key.purpose,
        p_attempt_id: write.key.attemptId, p_started_at: new Date(write.startedAt).toISOString(),
        p_expected_revision: write.expectedRevision, p_expected_token: write.expectedToken,
        p_next_token: write.nextToken, p_terminal_at_bats: write.terminalAtBats,
        p_terminal_browser_digest: write.terminalBrowserDigest,
      });
      if (error || !record(data)) throw fail();
      if (data.status === 'conflict' || data.status === 'completed' || data.status === 'expired') return { kind: data.status };
      if (data.status !== 'committed' || data.revision !== write.expectedRevision+1) throw fail();
      return { kind: 'committed', revision: write.expectedRevision+1 };
    },
  };
}
