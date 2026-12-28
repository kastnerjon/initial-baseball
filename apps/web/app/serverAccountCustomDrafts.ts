import 'server-only';
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { decodeAccountDraft, isAccountDraftId, summarizeAccountDraft, type AccountDraft, type SavedAccountDraft } from './accountCustomDraft';
import type { CustomLineupDraft } from './admin/custom-nine/customLineupDraftSession';
import { encodeCustomLineupV2IssuedRow } from './supabaseCustomLineupV2IssuedWriter';
import type { CustomLineupIssuedChallenge } from '@initial-baseball/daily';

const TABLE = 'account_custom_lineup_drafts';
const FIELDS = 'draft_id,revision,payload,issued_puzzle_id,updated_at';
export function accountCustomDraftsEnabled() { return process.env.CUSTOM_LINEUP_ACCOUNT_DRAFTS_ENABLED === 'true'; }
export function creatorLibraryScope(accountId: string): string {
  return createHash('sha256').update('initial-baseball:my-creations:v1:' + accountId).digest('hex');
}
type DraftFailure = { kind:'not_found' | 'conflict' | 'limit' };
type DraftResult = AccountDraft | DraftFailure;
function decodeRow(value: unknown): AccountDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Draft unavailable');
  const row = value as Record<string,unknown>;
  if (!isAccountDraftId(row.draft_id)) throw new Error('Draft unavailable');
  const parsed = decodeAccountDraft(row.issued_puzzle_id === null
    ? {kind:'saved',id:row.draft_id,revision:row.revision,updatedAt:row.updated_at,payload:row.payload}
    : {kind:'issued',puzzleId:row.issued_puzzle_id,revision:row.revision},row.draft_id);
  if (!parsed) throw new Error('Draft unavailable');
  return parsed;
}
function decodeRpc(value: unknown, id: string): DraftResult {
  const kind = value && typeof value === 'object' ? (value as Record<string,unknown>).kind : null;
  if (kind === 'not_found' || kind === 'conflict' || kind === 'limit') return {kind};
  const parsed = decodeAccountDraft(value,id);
  if (!parsed) throw new Error('Draft unavailable');
  return parsed;
}
export async function listAccountCustomDrafts(db:SupabaseClient, accountId:string) {
  const {data,error} = await db.from(TABLE).select(FIELDS).eq('account_id',accountId)
    .is('issued_puzzle_id',null).is('discarded_at',null).order('updated_at',{ascending:false}).order('draft_id',{ascending:true}).limit(101);
  if (error || !Array.isArray(data) || data.length > 100) throw new Error('Draft unavailable');
  return { accountScope:creatorLibraryScope(accountId), drafts:data.map(row=>{
    const draft=decodeRow(row);
    if (draft.kind !== 'saved') throw new Error('Draft unavailable');
    return summarizeAccountDraft(draft);
  }) };
}
export async function readAccountCustomDraft(db:SupabaseClient, accountId:string, id:string):Promise<AccountDraft | null> {
  const {data,error}=await db.from(TABLE).select(FIELDS).eq('account_id',accountId).eq('draft_id',id).is('discarded_at',null).maybeSingle();
  if (error) throw new Error('Draft unavailable');
  return data === null ? null : decodeRow(data);
}
export async function saveAccountCustomDraft(db:SupabaseClient, accountId:string, id:string, revision:number, payload:CustomLineupDraft):Promise<DraftResult> {
  const {data,error}=await db.rpc('save_account_custom_lineup_draft',{
    p_account_id:accountId,p_draft_id:id,p_expected_revision:revision,p_payload:payload,
  });
  if (error) throw new Error('Draft unavailable');
  return decodeRpc(data,id);
}
export type DraftForIssue = SavedAccountDraft & { expectedByline?: string };
export async function commitAccountCustomDraft(db:SupabaseClient, accountId:string,draft:DraftForIssue,challenge:CustomLineupIssuedChallenge,title:string):Promise<DraftResult & { submitted?: boolean }> {
  const {data,error}=await db.rpc(draft.expectedByline ? 'issue_community_draft_v2' : 'issue_account_custom_lineup_draft',{
    ...(draft.expectedByline ? {p_expected_byline:draft.expectedByline} : {}),
    p_account_id:accountId,p_draft_id:draft.id,p_expected_revision:draft.revision,p_expected_payload:draft.payload,
    p_issued_row:encodeCustomLineupV2IssuedRow(challenge,title,undefined,accountId),
  });
  if (error) throw new Error('Draft issuance unavailable');
  const receipt=decodeRpc(data,draft.id);
  return draft.expectedByline && receipt.kind==='issued' && data?.submitted===true
    ? {...receipt,submitted:true} : receipt;
}

export async function discardAccountCustomDraft(db:SupabaseClient,accountId:string,id:string,revision:number):Promise<'discarded'|'not_found'|'conflict'>{
  const {data,error}=await db.rpc('discard_account_custom_lineup_draft',{p_account_id:accountId,p_draft_id:id,p_expected_revision:revision});
  const kind=data&&typeof data==='object'?(data as Record<string,unknown>).kind:null;
  if(error||(kind!=='discarded'&&kind!=='not_found'&&kind!=='conflict'))throw new Error('Draft unavailable');
  return kind;
}
