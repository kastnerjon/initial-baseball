import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ACCOUNT_ID, isAccountResultLineupId } from './accountGameResultsContract';
import { accountActiveGameAdmissionsPaused } from './accountActiveGameAdmissions';
import { DISCOVER_RESULT_LIMIT, FIRST_SYNCED_DAILY, type UnplayedEvidence } from './discoverCompletions';
import { primaryDailyAccountCheckpointsEnabled } from './primaryDailyAccountCheckpointService';
import { canonicalCustomAttemptsEnabled } from './serverCanonicalCustomAttempt';
import { isCommunityEnabled } from './serverCommunity';
import { accountSaveScope } from './serverAccountSaveScope';

type Ids = { data: { id: unknown }[] | null; count: number | null; error: unknown };
function exact(reply: Ids, prefix: string, limit: number) {
  const { data, count, error } = reply;
  if (error || !Array.isArray(data) || data.length !== count || count > limit) throw new Error('Incomplete history');
  return data.map(({ id }) => {
    if (!isAccountResultLineupId(id) || !id.startsWith(prefix)) throw new Error('Invalid game');
    return id;
  });
}

// Only on a personal filter or draw. Never infer an absence from the Resume
// list: it deliberately omits expired, terminal and noncanonical attempts.
export async function readUnplayedEvidence(db: Pick<SupabaseClient,'from'>, accountId: string, origin: string,
  cutoff: string | null, signal: AbortSignal): Promise<UnplayedEvidence> {
  if (!ACCOUNT_ID.test(accountId)) throw new Error('Invalid owner');
  const saveScope = accountSaveScope(origin, accountId);
  if (accountActiveGameAdmissionsPaused()) return { saveScope, startedDaily: null, availableCustom: null };
  async function daily() {
    if (!cutoff || !primaryDailyAccountCheckpointsEnabled()) return null;
    const result = await db.from('primary_daily_account_checkpoints').select('id:puzzle_id', { count: 'exact' })
      .eq('account_id', accountId).gte('puzzle_date', FIRST_SYNCED_DAILY).limit(DISCOVER_RESULT_LIMIT).abortSignal(signal);
    return [...new Set(exact(result, 'daily-', DISCOVER_RESULT_LIMIT))];
  }
  async function community() {
    if (!isCommunityEnabled() || !canonicalCustomAttemptsEnabled()
      || process.env.CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED !== 'true') return null;
    const prefix = 'custom-lineup-v2-';
    const publicIds = exact(await db.from('community_current').select('id:puzzle_id', { count: 'exact' })
      .eq('state', 'public').limit(50).abortSignal(signal), prefix, 50);
    if (!publicIds.length) return [];
    // The immutable issuer must be a different known account. Include every
    // attempt for this player in exclusions, even legacy and ambiguous rows.
    const [others, attempts] = await Promise.all([
      db.from('custom_nine_issued_challenges').select('id:puzzle_id', { count: 'exact' })
        .in('puzzle_id', publicIds).eq('schema_version', 2).eq('ruleset_version', 'points-v4')
        .neq('creator_account_id', accountId).limit(50).abortSignal(signal),
      db.from('custom_nine_attempt_states').select('id:challenge_id', { count: 'exact' })
        .eq('result_account_id', accountId).in('challenge_id', publicIds).limit(DISCOVER_RESULT_LIMIT).abortSignal(signal),
    ]);
    const eligible = new Set(exact(others, prefix, 50));
    for (const id of exact(attempts, prefix, DISCOVER_RESULT_LIMIT)) eligible.delete(id);
    return publicIds.filter(id => eligible.has(id));
  }
  const [startedDaily, availableCustom] = await Promise.all([daily().catch(() => null), community().catch(() => null)]);
  return { saveScope, startedDaily, availableCustom };
}
