import { decodeAccountDraft, isAccountDraftId, isAccountDraftRevision, type AccountDraft, type SavedAccountDraft } from './accountCustomDraft';
import { CUSTOM_LINEUP_DRAFT_KEY, parseCustomLineupDraft, type CustomLineupDraft } from './admin/custom-nine/customLineupDraftSession';

type StoragePort = { getItem(key:string):string|null; setItem(key:string,value:string):void; removeItem(key:string):void };
function storage():StoragePort|undefined {
  try{return (globalThis as unknown as {sessionStorage?:StoragePort}).sessionStorage;}catch{return undefined;}
}
function get(key:string):string|null {try{return storage()?.getItem(key)??null;}catch{return null;}}
function put(key:string,value:string):boolean {try{const s=storage();if(!s)return false;s.setItem(key,value);return true;}catch{return false;}}
function remove(key:string){try{storage()?.removeItem(key);}catch{}}
export const newAccountDraftId=()=>globalThis.crypto.randomUUID();
export class AccountDraftBrowserError extends Error {
  constructor(readonly kind:'unavailable'|'conflict'|'account_changed'|'not_found'|'limit'|'invalid'){super(kind);}
}
function same(a:CustomLineupDraft,b:CustomLineupDraft):boolean{return JSON.stringify(a)===JSON.stringify(b);}
export const ACCOUNT_DRAFT_REQUEST_TIMEOUT_MS=15000;
/** Keep the native abort active until the response body has also been consumed. */
export async function withAccountDraftDeadline<T>(operation:(signal:AbortSignal)=>Promise<T>,external?:AbortSignal,timeout=ACCOUNT_DRAFT_REQUEST_TIMEOUT_MS):Promise<T>{
  const controller=new AbortController();
  const abort=()=>controller.abort();
  if(external?.aborted)abort();
  else external?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,timeout);
  try{
    if(controller.signal.aborted)throw new AccountDraftBrowserError('unavailable');
    return await operation(controller.signal);
  }finally{
    clearTimeout(timer);external?.removeEventListener('abort',abort);
  }
}
export async function verifyDraftSession(signal?:AbortSignal):Promise<string|null>{
  return withAccountDraftDeadline(async deadline=>{
    const response=await fetch('/api/account/session?view=identity',{credentials:'same-origin',cache:'no-store',signal:deadline});
    if(!response.ok)throw new AccountDraftBrowserError('unavailable');
    const value=await response.json() as {accountId?:unknown};
    if(value.accountId===null)return null;
    if(typeof value.accountId!=='string'||!value.accountId)throw new AccountDraftBrowserError('unavailable');
    return value.accountId;
  },signal);
}
async function decodeResponse(response:Response,id:string):Promise<AccountDraft>{
  if(!response.ok){
    let error:unknown;
    try{error=(await response.json() as {error?:unknown}).error;}catch{}
    if(response.status===401||error==='account_changed')throw new AccountDraftBrowserError('account_changed');
    if(error==='conflict')throw new AccountDraftBrowserError('conflict');
    if(error==='limit')throw new AccountDraftBrowserError('limit');
    if(response.status===404)throw new AccountDraftBrowserError('not_found');
    if(response.status===400)throw new AccountDraftBrowserError('invalid');
    throw new AccountDraftBrowserError('unavailable');
  }
  const draft=decodeAccountDraft(await response.json(),id);
  if(!draft)throw new AccountDraftBrowserError('unavailable');
  return draft;
}
export async function readBrowserAccountDraft(accountId:string,id:string,signal?:AbortSignal):Promise<AccountDraft|null>{
  return withAccountDraftDeadline(async deadline=>{
    const response=await fetch('/api/account/drafts?id='+encodeURIComponent(id),{credentials:'same-origin',cache:'no-store',
      headers:{'x-expected-account-id':accountId},signal:deadline});
    if(response.status===404)return null;
    return await decodeResponse(response,id);
  },signal);
}
export async function writeBrowserAccountDraft(accountId:string,id:string,revision:number,payload:CustomLineupDraft,signal?:AbortSignal):Promise<AccountDraft>{
  return withAccountDraftDeadline(async deadline=>{
    const response=await fetch('/api/account/drafts',{method:'POST',credentials:'same-origin',cache:'no-store',keepalive:true,
      headers:{'content-type':'application/json','x-expected-account-id':accountId},
      body:JSON.stringify({id,revision,payload}),signal:deadline});
    return await decodeResponse(response,id);
  },signal);
}

const IMPORT_KEY=CUSTOM_LINEUP_DRAFT_KEY+':account-import-v1';
export function hasBoundGuestDraft():boolean{return get(CUSTOM_LINEUP_DRAFT_KEY)!==null&&get(IMPORT_KEY)!==null;}
/** The stable import ID is written before the network call. A lost response can
 * retry the same creation; a different signed-in account never receives it. */
export async function importGuestAccountDraft(accountId:string,signal?:AbortSignal):Promise<AccountDraft|null>{
  const raw=get(CUSTOM_LINEUP_DRAFT_KEY);
  if(!raw){remove(IMPORT_KEY);return null;}
  if(raw.length>6000)return null;
  let payload:CustomLineupDraft|null;
  try{payload=parseCustomLineupDraft(JSON.parse(raw));}catch{return null;}
  if(!payload||(!payload.title.trim()&&!payload.slots.some(Boolean)))return null;
  let marker=get(IMPORT_KEY), id:string;
  if(marker!==null){
    let value:unknown;
    try{value=JSON.parse(marker);}catch{throw new AccountDraftBrowserError('invalid');}
    if(!value||typeof value!=='object'||Array.isArray(value))throw new AccountDraftBrowserError('invalid');
    const binding=value as Record<string,unknown>;
    if(binding.accountId!==accountId)throw new AccountDraftBrowserError('account_changed');
    if(!isAccountDraftId(binding.id))throw new AccountDraftBrowserError('invalid');
    id=binding.id;
  }else{
    id=newAccountDraftId();marker=JSON.stringify({id,accountId});
    if(!put(IMPORT_KEY,marker))throw new AccountDraftBrowserError('unavailable');
  }
  const result=await writeBrowserAccountDraft(accountId,id,0,payload,signal);
  if(result.kind==='saved'&&!same(result.payload,payload))throw new AccountDraftBrowserError('conflict');
  if(!signal?.aborted&&get(IMPORT_KEY)===marker&&get(CUSTOM_LINEUP_DRAFT_KEY)===raw){
    remove(CUSTOM_LINEUP_DRAFT_KEY);remove(IMPORT_KEY);
  }
  return result;
}

export type DraftRecovery = { revision:number; base:CustomLineupDraft; current:CustomLineupDraft; pending:{revision:number;payload:CustomLineupDraft}|null };
const recoveryKey=(accountId:string,id:string)=>'ib:account-custom-draft:v1:'+accountId+':'+id;
export function loadDraftRecovery(accountId:string,id:string):DraftRecovery|null{
  const raw=get(recoveryKey(accountId,id));
  if(!raw||raw.length>40000)return null;
  try{
    const v=JSON.parse(raw) as Record<string,unknown>;
    if(!v||!isAccountDraftRevision(v.revision,true))return null;
    const base=parseCustomLineupDraft(v.base),current=parseCustomLineupDraft(v.current);
    if(!base||!current)return null;
    let pending:DraftRecovery['pending']=null;
    if(v.pending!==null){
      const p=v.pending as Record<string,unknown>;
      if(!p||p.revision!==v.revision)return null;
      const payload=parseCustomLineupDraft(p.payload);
      if(!payload)return null;
      pending={revision:v.revision,payload};
    }
    return {revision:v.revision,base,current,pending};
  }catch{return null;}
}
export function persistDraftRecovery(accountId:string,id:string,value:DraftRecovery){
  if(!value.pending&&same(value.base,value.current)){remove(recoveryKey(accountId,id));return;}
  put(recoveryKey(accountId,id),JSON.stringify(value));
}
export function clearDraftRecovery(accountId:string,id:string){remove(recoveryKey(accountId,id));}
export function reconcileDraftRecovery(server:AccountDraft|null,local:DraftRecovery|null):{recovery:DraftRecovery;conflict:boolean}|null{
  if(server?.kind==='issued')return null;
  if(!server)return local?.revision===0?{recovery:local,conflict:false}:null;
  const clean={revision:server.revision,base:server.payload,current:server.payload,pending:null};
  if(!local)return {recovery:clean,conflict:false};
  if(local.revision===server.revision&&same(local.base,server.payload))
    return {recovery:local,conflict:false};
  if(local.pending&&server.revision===local.pending.revision+1&&same(local.pending.payload,server.payload))
    return {recovery:{...clean,current:local.current},conflict:false};
  // Retain this tab's unsaved changes, never silently overwrite a newer revision.
  return same(server.payload,local.current)?{recovery:clean,conflict:false}:{recovery:local,conflict:true};
}

/** Serialize saves, retry the exact pending body after an ambiguous response,
 * then deliver edits made while that request was in flight. */
export function createAccountDraftSaveQueue(initial:DraftRecovery,write:(revision:number,payload:CustomLineupDraft)=>Promise<AccountDraft>,onChange:(state:DraftRecovery)=>void){
  let state=initial;
  let active:Promise<AccountDraft|null>|null=null;
  let issued:AccountDraft|null=null;
  const changed=()=>onChange(state);
  const dirty=()=>!issued&&(state.pending!==null||!same(state.base,state.current));
  async function run():Promise<AccountDraft|null>{
    let result:AccountDraft|null=issued;
    while(dirty()){
      const pending=state.pending??{revision:state.revision,payload:state.current};
      state={...state,pending};changed();
      result=await write(pending.revision,pending.payload);
      if(result.kind==='issued'){issued=result;return result;}
      if(!same(result.payload,pending.payload)||(result.revision!==pending.revision&&result.revision!==pending.revision+1))
        throw new AccountDraftBrowserError('conflict');
      state={...state,revision:result.revision,base:result.payload,pending:null};changed();
    }
    return result;
  }
  return {
    snapshot:()=>state,dirty,
    /** A remote revision may replace only an idle, clean editor. */
    adoptClean(saved:SavedAccountDraft):boolean{
      if(active||dirty()||issued||saved.revision<state.revision)return false;
      if(saved.revision===state.revision&&!same(saved.payload,state.base))throw new AccountDraftBrowserError('conflict');
      if(saved.revision===state.revision)return false;
      state={revision:saved.revision,base:saved.payload,current:saved.payload,pending:null};changed();return true;
    },
    update(payload:CustomLineupDraft){
      if(issued||same(state.current,payload))return;
      state={...state,current:payload};changed();
    },
    flush():Promise<AccountDraft|null>{
      if(active)return active;
      active=run().finally(()=>{active=null;});return active;
    },
  };
}
