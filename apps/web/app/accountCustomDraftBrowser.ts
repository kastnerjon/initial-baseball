import { decodeAccountDraft, isAccountDraftId, isAccountDraftRevision, type AccountDraft, type SavedAccountDraft } from './accountCustomDraft';
import { CUSTOM_LINEUP_DRAFT_KEY, parseCustomLineupDraft, type CustomLineupDraft } from './admin/custom-nine/customLineupDraftSession';

type StoragePort = { readonly length:number; key(index:number):string|null; getItem(key:string):string|null; setItem(key:string,value:string):void; removeItem(key:string):void };
function storage(kind:'localStorage'|'sessionStorage'):StoragePort|undefined {
  try{return (globalThis as unknown as Record<typeof kind,StoragePort|undefined>)[kind];}catch{return undefined;}
}
function get(store:StoragePort|undefined,key:string):string|null {try{return store?.getItem(key)??null;}catch{return null;}}
function put(store:StoragePort|undefined,key:string,value:string):boolean {try{if(!store)return false;store.setItem(key,value);return true;}catch{return false;}}
function remove(store:StoragePort|undefined,key:string){try{store?.removeItem(key);}catch{}}
function durableGet(key:string){return get(storage('localStorage'),key)??get(storage('sessionStorage'),key);}
function durablePut(key:string,value:string):boolean {
  if(put(storage('localStorage'),key,value)){remove(storage('sessionStorage'),key);return true;}
  // A stale durable value must never mask the newer session fallback.
  if(get(storage('localStorage'),key)!==null)return false;
  put(storage('sessionStorage'),key,value);return false;
}
function durableRemove(key:string){remove(storage('localStorage'),key);remove(storage('sessionStorage'),key);}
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

const GUEST_KEY=CUSTOM_LINEUP_DRAFT_KEY+':durable-v2';
const boundGuestKey=(accountId:string)=>GUEST_KEY+':owner:'+accountId;
const LEGACY_IMPORT_KEY=CUSTOM_LINEUP_DRAFT_KEY+':account-import-v1';
type GuestDraft={id:string;accountId:string|null;payload:CustomLineupDraft};
function parseGuestDraft(raw:string|null):GuestDraft|null{
  if(!raw||raw.length>12000)return null;
  try{
    const v=JSON.parse(raw) as Record<string,unknown>;
    if(!v||!isAccountDraftId(v.id)||(v.accountId!==null&&typeof v.accountId!=='string'))return null;
    const payload=parseCustomLineupDraft(v.payload);
    return payload?{id:v.id,accountId:v.accountId as string|null,payload}:null;
  }catch{return null;}
}
function nonempty(payload:CustomLineupDraft){return !!payload.title.trim()||payload.slots.some(Boolean);}
function getGuestDraft():GuestDraft|null{
  const raw=durableGet(GUEST_KEY);
  if(raw!==null)return parseGuestDraft(raw);
  // Promote the prior same-tab guest draft once, without changing the off-flag builder.
  const legacy=get(storage('sessionStorage'),CUSTOM_LINEUP_DRAFT_KEY);
  if(!legacy||legacy.length>6000)return null;
  try{
    const payload=parseCustomLineupDraft(JSON.parse(legacy));
    if(!payload||!nonempty(payload))return null;
    const marker=get(storage('sessionStorage'),LEGACY_IMPORT_KEY);
    let id=newAccountDraftId(),accountId:string|null=null;
    if(marker){
      const bound=JSON.parse(marker) as Record<string,unknown>;
      if(!isAccountDraftId(bound.id)||typeof bound.accountId!=='string')return null;
      id=bound.id;accountId=bound.accountId;
    }
    const draft={id,accountId,payload};
    const serialized=JSON.stringify(draft);
    durablePut(GUEST_KEY,serialized);
    if(durableGet(GUEST_KEY)!==serialized)return null;
    remove(storage('sessionStorage'),CUSTOM_LINEUP_DRAFT_KEY);remove(storage('sessionStorage'),LEGACY_IMPORT_KEY);
    return draft;
  }catch{return null;}
}
export function hasBoundGuestDraft():boolean{return getGuestDraft()?.accountId!=null;}
export function loadDurableGuestDraft():{id:string;payload:CustomLineupDraft}|null{
  const draft=getGuestDraft();return draft&&draft.accountId===null?{id:draft.id,payload:draft.payload}:null;
}
/** Capture one editor's identity. Do not let an older guest editor resurrect an
 * imported draft or overwrite a different guest draft on this browser. */
export function saveDurableGuestDraft(id:string,payload:CustomLineupDraft,previouslyStored:boolean):{stored:boolean;durable:boolean}{
  const current=getGuestDraft();
  if(current&&(current.accountId!==null||current.id!==id)||!current&&previouslyStored)return {stored:previouslyStored,durable:false};
  if(!nonempty(payload)&&!current)return {stored:false,durable:true};
  const raw=JSON.stringify({id,accountId:null,payload});
  const durable=durablePut(GUEST_KEY,raw);
  return {stored:durableGet(GUEST_KEY)===raw,durable};
}
export function clearDurableGuestDraft(id:string){
  const draft=getGuestDraft();
  if(draft?.id===id&&draft.accountId===null)durableRemove(GUEST_KEY);
}
/** Bind before delivery, then move the pending import into the verified
 * owner's partition so a different account or a new guest can draft normally.
 * The global marker is retained if durable owner storage cannot be confirmed. */
function claimGuestImport(accountId:string):GuestDraft|null{
  const key=boundGuestKey(accountId);
  const pending=parseGuestDraft(durableGet(key));
  if(pending?.accountId===accountId)return pending;
  const guest=getGuestDraft();
  if(!guest||!nonempty(guest.payload)||(guest.accountId!==null&&guest.accountId!==accountId))return null;
  const bound={...guest,accountId};
  const marker=JSON.stringify(bound);
  durablePut(GUEST_KEY,marker);
  if(durableGet(GUEST_KEY)!==marker)throw new AccountDraftBrowserError('unavailable');
  if(durablePut(key,marker)&&durableGet(key)===marker&&durableGet(GUEST_KEY)===marker)
    durableRemove(GUEST_KEY);
  return bound;
}
export async function importGuestAccountDraft(accountId:string,signal?:AbortSignal):Promise<AccountDraft|null>{
  if(signal?.aborted)throw new AccountDraftBrowserError('unavailable');
  // Serialize only the storage claim, not the network request.
  const locks=(globalThis as unknown as {navigator?:{locks?:{request<T>(name:string,options:{signal?:AbortSignal},callback:()=>T):Promise<T>}}}).navigator?.locks;
  const draft=locks
    ? await locks.request('ib:custom-guest-import',{...(signal?{signal}:{})},()=>claimGuestImport(accountId))
    : claimGuestImport(accountId);
  if(!draft)return null;
  if(signal?.aborted)throw new AccountDraftBrowserError('unavailable');
  const key=boundGuestKey(accountId),marker=JSON.stringify(draft);
  function clearExact(){
    if(durableGet(key)===marker)durableRemove(key);
    if(durableGet(GUEST_KEY)===marker)durableRemove(GUEST_KEY);
  }
  try{
    const result=await writeBrowserAccountDraft(accountId,draft.id,0,draft.payload,signal);
    if(result.kind==='saved'&&!same(result.payload,draft.payload))throw new AccountDraftBrowserError('conflict');
    if(!signal?.aborted)clearExact();
    return result;
  }catch(error){
    // A conflict (unlike generic not_found) proves this owner has the draft.
    // Preserve the original payload as explicit unsynced recovery.
    if(!signal?.aborted&&error instanceof AccountDraftBrowserError&&error.kind==='conflict'){
      const blank:CustomLineupDraft={title:'',slots:draft.payload.slots.map(()=>null),strikeLimit:3};
      if(persistDraftRecovery(accountId,draft.id,draft.id,{revision:0,base:blank,current:draft.payload,pending:{revision:0,payload:draft.payload}}))clearExact();
    }
    throw error;
  }
}

export type DraftRecovery = { revision:number; base:CustomLineupDraft; current:CustomLineupDraft; pending:{revision:number;payload:CustomLineupDraft}|null };
const recoveryPrefix=(accountId:string)=>'ib:account-custom-draft:v2:'+accountId+':';
const recoveryKey=(accountId:string,id:string,editorId:string)=>recoveryPrefix(accountId)+id+':'+editorId;
function parseRecovery(raw:string|null):DraftRecovery|null{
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
export function loadDraftRecovery(accountId:string,id:string,editorId:string):DraftRecovery|null{
  if(!isAccountDraftId(id)||!isAccountDraftId(editorId))return null;
  return parseRecovery(durableGet(recoveryKey(accountId,id,editorId)));
}
export function persistDraftRecovery(accountId:string,id:string,editorId:string,value:DraftRecovery):boolean{
  const key=recoveryKey(accountId,id,editorId);
  if(!value.pending&&same(value.base,value.current)){durableRemove(key);return true;}
  return durablePut(key,JSON.stringify(value));
}
export function clearDraftRecovery(accountId:string,id:string,editorId:string){durableRemove(recoveryKey(accountId,id,editorId));}
export type DraftRecoverySummary={id:string;editorId:string;title:string;selected:number;slots:number};
/** Only after verified account selection. Never mix local recovery with
 * acknowledged server rows or inspect other accounts' recovery payloads. */
export function listDraftRecoveries(accountId:string):DraftRecoverySummary[]{
  const prefix=recoveryPrefix(accountId),keys=new Set<string>();
  for(const store of [storage('localStorage'),storage('sessionStorage')]){
    try{for(let i=0;store&&i<store.length;i++){const key=store.key(i);if(key?.startsWith(prefix))keys.add(key);}}catch{}
  }
  const items:DraftRecoverySummary[]=[];
  for(const key of keys){
    const [id,editorId,...rest]=key.slice(prefix.length).split(':');
    if(rest.length||!isAccountDraftId(id)||!isAccountDraftId(editorId))continue;
    const recovery=loadDraftRecovery(accountId,id,editorId);
    if(!recovery||(!recovery.pending&&same(recovery.base,recovery.current)))continue;
    items.push({id,editorId,title:recovery.current.title.trim()||'Untitled lineup',selected:recovery.current.slots.filter(Boolean).length,slots:recovery.current.slots.length});
  }
  return items;
}
export function reconcileDraftRecovery(server:AccountDraft|null,local:DraftRecovery|null):{recovery:DraftRecovery;conflict:boolean}|null{
  if(server?.kind==='issued')return local?{recovery:local,conflict:true}:null;
  if(!server)return local?{recovery:local,conflict:local.revision!==0}:null;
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
      // Another device may have issued while this editor has unsaved changes.
      // Retain its journal for an explicit copy instead of treating the receipt as a save acknowledgement.
      if(result.kind==='issued')throw new AccountDraftBrowserError('conflict');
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
