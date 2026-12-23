import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PrimaryDailyCompletionStore } from './primaryDailyCompletionService';
import { encodeDailyCompletedResultRow } from './supabaseDailyCompletedResultRowCodec';
import { encodeDailyAtBatResultRow } from './supabaseDailyAtBatResultRowCodec';

/** Only called by the trusted signed terminal service; no public route. */
export function createSupabasePrimaryDailyCompletionStore(client: Pick<SupabaseClient, 'rpc'>): PrimaryDailyCompletionStore {
  return {
    async commit(input) {
      const fail = () => { throw new Error('Primary Daily completion unavailable.'); };
      let response;
      try {
        response = await client.rpc('commit_primary_daily_signed_completion', {
          p_attempt_id: input.attemptId, p_started_at: input.startedAt,
          p_browser_digest: input.browserDigest, p_account_id: input.accountId,
          p_purpose: input.purpose, p_result: encodeDailyCompletedResultRow(input.completion),
          p_rows: input.atBats.map(encodeDailyAtBatResultRow),
        });
      } catch { return fail(); }
      const value: unknown = response.data;
      if (response.error !== null || !value || typeof value !== 'object' || Array.isArray(value)
        || !('status' in value) || (value.status !== 'created' && value.status !== 'existing')
        || !('eligible' in value) || typeof value.eligible !== 'boolean') return fail();
      return { status: value.status, eligible: value.eligible };
    },
  };
}
