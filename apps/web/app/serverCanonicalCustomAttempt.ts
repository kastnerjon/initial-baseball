import 'server-only';
import { RetiredCustomLineup } from './serverCustomLineupRetirement';
import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { validateCustomLineupPuzzleId } from '@initial-baseball/daily';
import { createCustomLineupV2AttemptBrowserCredential } from './customNineAttemptBrowserCredential';
import { createCustomLineupV2CreatorBrowserMarker } from './customNineCreatorBrowser';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { decodeCustomLineupV2AttemptRow, isCustomAccountUuid } from './customNineAttemptRowCodec';
import { CUSTOM_ISSUED_COLUMNS, decodeCustomLineupV2IssuedRow } from './supabaseCustomLineupV2IssuedReader';
import { SCOPED_ATTEMPT_COLUMNS } from './supabaseCustomLineupV2ReservationRepository';

const DIGEST=/^[a-f0-9]{64}$/;
const ATTEMPT=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const unavailable=()=>new Error('Canonical Custom attempt unavailable.');
export type CanonicalCustomAttempt=Readonly<{kind:'account';accountId:string;challengeId:string;
  attemptId:string;browserKeyDigest:string;cookieHeader:string|null}>;
export type CustomAttemptAccess=string|null|CanonicalCustomAttempt;

export function canonicalCustomAttemptsEnabled(env:Record<string,string|undefined>=process.env) {
  return env.CUSTOM_CANONICAL_ACCOUNT_ATTEMPTS_ENABLED==='true'
    && env.ACCOUNT_GAME_RESULTS_ENABLED==='true' && env.CUSTOM_RESULT_ACCOUNT_LINKS_ENABLED==='true';
}
function scope(accountId:string,challengeId:string) {
  validateCustomLineupPuzzleId(challengeId);
  if (!isCustomAccountUuid(accountId)) throw unavailable();
}
function record(value:unknown):value is Record<string,unknown> {
  return !!value && typeof value==='object' && !Array.isArray(value);
}
function key(value:unknown,accountId:string,challengeId:string,cookieHeader:string|null):CanonicalCustomAttempt {
  if (!record(value) || typeof value.attempt_id!=='string' || !ATTEMPT.test(value.attempt_id)
    || typeof value.browser_key_digest!=='string' || !DIGEST.test(value.browser_key_digest)) throw unavailable();
  return {kind:'account',accountId,challengeId,attemptId:value.attempt_id,browserKeyDigest:value.browser_key_digest,cookieHeader};
}

/** Private indexed exact owner read; no raw nonce is reconstructed or sent to
 * a different browser. The HTTP boundary already verified the account. */
export async function readCanonicalCustomAttempt(accountId:string,challengeId:string,cookieHeader:string|null,
  db:Pick<SupabaseClient,'from'>=createServerSupabaseClient()):Promise<(CanonicalCustomAttempt & {revision:number})|null> {
  const data = await canonicalRow(db,accountId,challengeId,
    'attempt_id,browser_key_digest,result_account_bound,result_account_id,result_account_verified_revision,revision,creator_seen');
  return data && { ...key(data,accountId,challengeId,cookieHeader), revision:data.revision };
}

async function canonicalRow(db:Pick<SupabaseClient,'from'>, accountId:string, challengeId:string, columns:string):
  Promise<(Record<string,unknown> & {revision:number})|null> {
  scope(accountId,challengeId);
  const {data,error}=await db.from('custom_nine_attempt_states')
    .select<string, Record<string, unknown>>(columns)
    .eq('challenge_id',challengeId).eq('result_account_id',accountId).eq('canonical_account_attempt',true).maybeSingle();
  if (error) throw unavailable();
  if (data===null) return null;
  if (!record(data) || data.result_account_bound!==true || data.result_account_id!==accountId
    || data.creator_seen!==false || typeof data.revision!=='number' || !Number.isSafeInteger(data.revision) || data.revision<0
    || data.result_account_verified_revision!==data.revision) throw unavailable();
  return { ...data, revision:data.revision };
}

/** Only after verified non-creator admission, only for a guess. Keep the
 * attempt as the outer row: a missing issued challenge must fail closed,
 * never look like a missing canonical attempt eligible for legacy fallback.
 * These private inputs live for one request. The existing CAS still decides
 * which device may commit and receive the outcome. */
export async function readCanonicalCustomResolution(accountId:string, challengeId:string, cookieHeader:string|null,
  db:Pick<SupabaseClient,'from'>=createServerSupabaseClient()) {
  const row=await canonicalRow(db,accountId,challengeId,SCOPED_ATTEMPT_COLUMNS
    + ',canonical_account_attempt,issued:custom_nine_issued_challenges(' + CUSTOM_ISSUED_COLUMNS + ')');
  if (row===null) return null;
  if (row.canonical_account_attempt!==true || row.challenge_id!==challengeId) throw unavailable();
  const access=key(row,accountId,challengeId,cookieHeader);
  const challenge=decodeCustomLineupV2IssuedRow(row.issued);
  if (challenge.puzzleId!==challengeId) throw unavailable();
  const state=decodeCustomLineupV2AttemptRow(row,challenge.canonicalPlayerIds.length,challenge.strikeLimit);
  return { access, challenge, state };
}
export type CanonicalCustomResolution = NonNullable<Awaited<ReturnType<typeof readCanonicalCustomResolution>>>;

/** Actual bootstrap only, after verifying the exact frozen opening. */
export async function selectCanonicalCustomAttempt(accountId:string,challengeId:string,initialToken:string,cookieHeader:string|null,
  db:Pick<SupabaseClient,'rpc'>=createServerSupabaseClient()):Promise<
    {kind:'ready';access:CanonicalCustomAttempt}|{kind:'ambiguous'|'conflict'|'not_found'|'creator'}> {
  scope(accountId,challengeId);
  if (typeof initialToken!=='string' || Buffer.byteLength(initialToken)<1 || Buffer.byteLength(initialToken)>4096) throw unavailable();
  const {data,error}=await db.rpc('select_custom_lineup_account_attempt',{
    p_account_id:accountId,p_challenge_id:challengeId,p_initial_token:initialToken,p_new_digest:randomBytes(32).toString('hex'),
  });
  if (error?.code === 'PT410') throw new RetiredCustomLineup();
  if (error || !record(data)) throw unavailable();
  if (data.status==='ambiguous'||data.status==='conflict'||data.status==='not_found'||data.status==='creator') return {kind:data.status};
  if (data.status!=='ready') throw unavailable();
  return {kind:'ready',access:key(data,accountId,challengeId,cookieHeader)};
}

/** Typed server-only access is constructed by the trusted exact owner lookup,
 * never by deserializing request JSON. Legacy callers still require a signed
 * browser cookie. Creator markers are checked independently on both paths. */
export function inspectCustomAttemptAccess(secret:string,access:CustomAttemptAccess,challengeId:string,accountScope?:string|null) {
  const canonical=typeof access==='object' && access!==null ? access : null;
  const cookieHeader=canonical?canonical.cookieHeader:access as string|null;
  const creator=createCustomLineupV2CreatorBrowserMarker(secret).inspect(cookieHeader,challengeId);
  const browser=canonical
    ? canonical.kind==='account' && canonical.challengeId===challengeId && canonical.accountId===accountScope
      && DIGEST.test(canonical.browserKeyDigest) && ATTEMPT.test(canonical.attemptId)
      ? {kind:'valid' as const,browserKeyDigest:canonical.browserKeyDigest} : {kind:'invalid' as const}
    : createCustomLineupV2AttemptBrowserCredential(secret).inspect(cookieHeader,challengeId);
  return {creator,browser};
}
