import 'server-only';
import { createCustomLineupV2AttemptBrowserCredential } from './customNineAttemptBrowserCredential';
import { getDailyProgressionSecret } from './dailyProgressionSecret';
import { createServerSupabaseClient } from './serverSupabaseClient';
import type { CustomResultAccountScope } from './supabaseCustomLineupV2ReservationRepository';

/** Check an existing browser attempt before exposing personal comparison/name
 * readback. Never issue a browser credential, infer ownership, or reveal IDs.
 * The gameplay repository separately enforces this scope on every saved read
 * and CAS; this check is used only by comparison/display routes.
 */
export async function permitsCustomAttemptRead(
  puzzleId: string, cookieHeader: string | null, accountScope: CustomResultAccountScope,
): Promise<boolean> {
  if (accountScope === undefined) return true;
  const browser = createCustomLineupV2AttemptBrowserCredential(getDailyProgressionSecret()).inspect(cookieHeader,puzzleId);
  if (browser.kind !== 'valid') return false;
  const {data,error} = await createServerSupabaseClient().from('custom_nine_attempt_states')
    .select('result_account_bound,result_account_id,result_account_verified_revision,revision')
    .eq('challenge_id',puzzleId).eq('browser_key_digest',browser.browserKeyDigest).maybeSingle();
  if (error) throw new Error('Custom attempt unavailable.');
  if (!data || typeof data.result_account_bound !== 'boolean') return false;
  if (!data.result_account_bound) return data.result_account_id === null && data.result_account_verified_revision === null;
  return accountScope !== null && data.result_account_id === accountScope
    && data.result_account_verified_revision === data.revision;
}
