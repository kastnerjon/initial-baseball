import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { validateIssuedDailyCalendarDate } from '@initial-baseball/daily';
import { requiredPrimaryStart } from './forwardPrimaryPolicy';

/** A missing RPC is tolerated only before rollout, for the prior schema. */
export async function verifyForwardPrimaryCutoff(client: Pick<SupabaseClient, 'rpc'>,
  expected = requiredPrimaryStart()): Promise<string | null> {
  const { data, error } = await client.rpc('original_primary_release_cutoff');
  if (error) {
    if (expected === null && error.code === 'PGRST202') return null;
    throw new Error('Permanent Daily policy unavailable.');
  }
  if (data !== null) {
    if (typeof data !== 'string' || data < '0001-01-01') throw new Error('Invalid permanent Daily policy.');
    validateIssuedDailyCalendarDate(data);
  }
  if (data !== expected) throw new Error('Permanent Daily policy mismatch.');
  return expected;
}
