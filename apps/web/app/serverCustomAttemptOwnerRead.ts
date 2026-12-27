import 'server-only';
import { inspectCustomAttemptAccess, type CustomAttemptAccess } from './serverCanonicalCustomAttempt';
import { getDailyProgressionSecret } from './dailyProgressionSecret';
import { createServerSupabaseClient } from './serverSupabaseClient';
import type { CustomResultAccountScope } from './supabaseCustomLineupV2ReservationRepository';

/** Check an existing browser attempt before exposing personal comparison/name
 * readback. Never issue a browser credential, infer ownership, or reveal IDs.
 * The gameplay repository separately enforces this scope on every saved read
 * and CAS; this check is used only by comparison/display routes.
 */
export async function permitsCustomAttemptRead(
  puzzleId: string, cookieHeader: CustomAttemptAccess, accountScope: CustomResultAccountScope, requireBound = false,
): Promise<boolean> {
  if (accountScope === undefined) return typeof cookieHeader !== 'object' || cookieHeader === null;
  const {creator,browser}=inspectCustomAttemptAccess(getDailyProgressionSecret(),cookieHeader,puzzleId,accountScope);
  if (creator!=='unmarked' || browser.kind !== 'valid') return false;
  const {data,error} = await createServerSupabaseClient().from('custom_nine_attempt_states')
    .select('attempt_id,result_account_bound,result_account_id,result_account_verified_revision,revision')
    .eq('challenge_id',puzzleId).eq('browser_key_digest',browser.browserKeyDigest).maybeSingle();
  if (error) throw new Error('Custom attempt unavailable.');
  if (!data || typeof data.result_account_bound !== 'boolean') return false;
  if (typeof cookieHeader==='object' && cookieHeader!==null && data.attempt_id!==cookieHeader.attemptId) return false;
  if (!data.result_account_bound) return !requireBound && (typeof cookieHeader!=='object' || cookieHeader===null)
    && data.result_account_id === null && data.result_account_verified_revision === null;
  return accountScope !== null && data.result_account_id === accountScope
    && data.result_account_verified_revision === data.revision;
}
