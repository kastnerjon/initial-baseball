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
const GUEST_PREFIX=CUSTOM_LINEUP_DRAFT_KEY+':guest-v3:';
const GUEST_TAB_KEY=CUSTOM_LINEUP_DRAFT_KEY+':guest-tab-v3';
const GUEST_LAST_KEY=CUSTOM_LINEUP_DRAFT_KEY+':guest-last-v3';
const GUEST_INTENT_KEY=CUSTOM_LINEUP_DRAFT_KEY+':guest-intent-v3';
const boundGuestKey=(accountId:string)=>GUEST_KEY+':owner:'+accountId;
const LEGACY_IMPORT_KEY=CUSTOM_LINEUP_DRAFT_KEY+':account-import-v1';
type GuestDraft={id:string;accountId:string|null;payload:CustomLineupDraft;isolated?:true};
const guestKey=(id:string)=>GUEST_PREFIX+id;
function parseGuestDraft(raw:string|null):GuestDraft|null{
  if(!raw||raw.length>12000)return null;
  try{
    const v=JSON.parse(raw) as Record<string,unknown>;
    if(!v||!isAccountDraftId(v.id)||(v.accountId!==null&&typeof v.accountId!=='string'))return null;
    const payload=parseCustomLineupDraft(v.payload);
    return payload?{id:v.id,accountId:v.accountId as string|null,payload,...(v.isolated===true?{isolated:true as const}:{})}:null;
  }catch{return null;}
}
function nonempty(payload:CustomLineupDraft){
  return !!payload.title.trim()||payload.slots.some(Boolean)||payload.slots.length!==9||payload.strikeLimit!==3||payload.hintTypes!==undefined;
}
function readGuest(id:string|null):GuestDraft|null{
  return isAccountDraftId(id)?parseGuestDraft(durableGet(guestKey(id))):null;
}
function selectedGuest(){return readGuest(get(storage('sessionStorage'),GUEST_TAB_KEY));}
// An unchanged second editor selects the visible source, not a new durable
// copy. Its tab-local snapshot fences implicit adoption against later edits.
function clearGuestSelection(){
  const tab=storage('sessionStorage');
  remove(tab,GUEST_TAB_KEY);remove(tab,GUEST_INTENT_KEY);
}
function selectGuest(id:string,expected?:GuestDraft):boolean{
  clearGuestSelection();
  const tab=storage('sessionStorage');
  if(expected&&!put(tab,GUEST_INTENT_KEY,JSON.stringify(expected)))return false;
  if(put(tab,GUEST_TAB_KEY,id))return true;
  clearGuestSelection();return false;
}
function forgetGuest(id:string){
  durableRemove(guestKey(id));
  if(durableGet(GUEST_LAST_KEY)===id)durableRemove(GUEST_LAST_KEY);
  if(get(storage('sessionStorage'),GUEST_TAB_KEY)===id)clearGuestSelection();
}
function allGuests():GuestDraft[]{
  const keys=new Set<string>();
  for(const store of [storage('localStorage'),storage('sessionStorage')]){
    try{for(let i=0;store&&i<store.length;i++){const key=store.key(i);if(key?.startsWith(GUEST_PREFIX))keys.add(key);}}catch{}
  }
  const rows:GuestDraft[]=[];
  for(const key of keys){const draft=parseGuestDraft(durableGet(key));if(draft&&key===guestKey(draft.id)&&nonempty(draft.payload))rows.push(draft);}
  return rows;
}
// Only the originating tab's legacy session draft is eligible for implicit import.
function promoteLegacySession():GuestDraft|null{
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
    const draft={id,accountId,payload},raw=JSON.stringify(draft);
    durablePut(guestKey(id),raw);
    if(durableGet(guestKey(id))!==raw||!selectGuest(id))return null;
    durablePut(GUEST_LAST_KEY,id);
    remove(storage('sessionStorage'),CUSTOM_LINEUP_DRAFT_KEY);remove(storage('sessionStorage'),LEGACY_IMPORT_KEY);
    return draft;
  }catch{return null;}
}
function guestSource(requestedId?:string):GuestDraft|null{
  if(requestedId)return readGuest(requestedId);
  const own=selectedGuest()??promoteLegacySession();
  if(own?.accountId===null)return own;
  const last=readGuest(durableGet(GUEST_LAST_KEY));
  if(last?.accountId===null)return last;
  return allGuests().find(d=>d.accountId===null)??null;
}
export function loadDurableGuestDraft():{id:string;payload:CustomLineupDraft}|null{
  const draft=guestSource();return draft&&draft.accountId===null?{id:draft.id,payload:draft.payload}:null;
}
export function listDurableGuestDrafts():{id:string;title:string}[]{
  return allGuests().filter(d=>d.accountId===null).map(d=>({id:d.id,title:d.payload.title.trim()||'Untitled lineup'}));
}
type BrowserLocks={request<T>(name:string,options:{signal?:AbortSignal;ifAvailable?:boolean},callback:(lock:unknown|null)=>T|Promise<T>):Promise<T>};
function guestLocks(){return (globalThis as unknown as {navigator?:{locks?:BrowserLocks}}).navigator?.locks;}
const guestEditorLock=(id:string)=>'ib:custom-guest-editor:'+id;
// A live editor may reuse an existing UUID only while it owns this browser-wide
// lease. Other editors get a new UUID, but persist it only on a real edit.
async function tryGuestEditorLease(id:string,signal?:AbortSignal):Promise<(()=>void)|null>{
  const locks=guestLocks();
  if(!locks||signal?.aborted)return null;
  return new Promise(resolve=>{
    void locks.request(guestEditorLock(id),{ifAvailable:true},lock=>{
      if(!lock||signal?.aborted){resolve(null);return;}
      return new Promise<void>(release=>{
        const close=()=>{signal?.removeEventListener('abort',close);release();};
        signal?.addEventListener('abort',close,{once:true});resolve(close);
      });
    }).catch(()=>resolve(null));
  });
}
export type GuestDraftEditor={
  id:string;payload:CustomLineupDraft|null;stored:boolean;durable:boolean;
  save(payload:CustomLineupDraft):void;close():void;resume():Promise<void>;
};
/** Resume a stable guest draft without copying on mount. If another editor
 * owns it, or Web Locks are unavailable, fork lazily on the first real edit.
 * Never take a bound account's draft or overwrite an observed newer payload. */
export async function beginDurableGuestDraft(requestedId?:string,signal?:AbortSignal):Promise<GuestDraftEditor>{
  const initial=guestSource(requestedId);
  let source=initial?.accountId===null?initial:null;
  let id=source?.id??newAccountDraftId();
  let lease=await tryGuestEditorLease(id,signal);
  let reused=false;
  if(source&&lease&&!source.isolated){
    const current=readGuest(id);
    if(current?.accountId===null&&!current.isolated){source=current;reused=true;}
    else source=null;
  }
  if(!reused&&initial){
    lease?.();id=newAccountDraftId();lease=await tryGuestEditorLease(id,signal);
  }
  if(signal?.aborted){lease?.();throw new AccountDraftBrowserError('unavailable');}
  const selected=source?selectGuest(source.id,reused?undefined:source):false;
  if(!source)clearGuestSelection();
  let baseline=source?.payload??null,closed=false,lifecycle=0;
  const editor:GuestDraftEditor={
    id,payload:baseline,stored:reused,durable:!source||(selected&&get(storage('localStorage'),guestKey(source.id))!==null),
    save(payload){
      // Hydration, repeated renders, and unchanged stale editors never create
      // copies. Only a changed payload may produce a separate recovery draft.
      if(baseline&&same(baseline,payload))return;
      if(!editor.stored&&!nonempty(payload)){baseline=payload;return;}
      if(editor.stored){
        const current=readGuest(editor.id);
        if(closed||current?.accountId!==null||!baseline||!same(current.payload,baseline)){
          lease?.();lease=null;lifecycle++;editor.id=newAccountDraftId();editor.stored=false;closed=false;
        }
      }
      const result=saveDurableGuestDraft(editor.id,payload,editor.stored,!lease);
      editor.stored=result.stored;editor.durable=result.durable;
      if(result.stored)baseline=payload;
    },
    close(){
      lifecycle++;closed=true;
      // A normally owned draft can also change after navigation releases its
      // lease. Keep the exact last displayed selection for subsequent adoption.
      const tab=storage('sessionStorage');
      if(editor.stored&&baseline&&get(tab,GUEST_TAB_KEY)===editor.id)
        put(tab,GUEST_INTENT_KEY,JSON.stringify({id:editor.id,accountId:null,payload:baseline}));
      lease?.();lease=null;
    },
    async resume(){
      if(!closed)return;
      const attempt=++lifecycle,originalId=editor.id;
      const acquired=await tryGuestEditorLease(originalId,signal);
      if(attempt!==lifecycle||originalId!==editor.id||signal?.aborted){acquired?.();return;}
      const current=readGuest(originalId);
      if(acquired&&(!editor.stored||(current?.accountId===null&&!current.isolated&&baseline&&same(current.payload,baseline)))){
        lease=acquired;closed=false;
      }else acquired?.();
    },
  };
  return editor;
}
export function saveDurableGuestDraft(id:string,payload:CustomLineupDraft,previouslyStored:boolean,isolated=false):{stored:boolean;durable:boolean}{
  const current=readGuest(id);
  if(current?.accountId!=null||(!current&&previouslyStored))return {stored:false,durable:false};
  if(!nonempty(payload)&&!current)return {stored:false,durable:true};
  const raw=JSON.stringify({id,accountId:null,payload,...(isolated?{isolated:true}:{})});
  const durable=durablePut(guestKey(id),raw);
  const stored=durableGet(guestKey(id))===raw;
  if(!stored)return {stored:false,durable:false};
  const selected=selectGuest(id);
  durablePut(GUEST_LAST_KEY,id);
  return {stored:true,durable:durable&&selected};
}
export async function clearDurableGuestDraft(id:string):Promise<void>{
  const discard=()=>{const draft=readGuest(id);if(draft?.accountId===null)forgetGuest(id);};
  const locks=guestLocks();
  if(!locks){discard();return;}
  await locks.request(guestEditorLock(id),{ifAvailable:true},lock=>{
    if(!lock)throw new AccountDraftBrowserError('conflict');
    discard();
  });
}
/** Bind only this tab's selected draft (or an already-bound owner retry).
 * A different browser tab opening My Account cannot claim the last guest copy. */
function claimGuestImport(accountId:string,requestedId?:string):GuestDraft|null{
  const key=boundGuestKey(accountId);
  const pending=parseGuestDraft(durableGet(key));
  if(pending?.accountId===accountId){
    if(requestedId&&pending.id!==requestedId)throw new AccountDraftBrowserError('conflict');
    return pending;
  }
  const guest=requestedId?readGuest(requestedId):selectedGuest()??promoteLegacySession()??allGuests().find(d=>d.accountId===accountId);
  if(!guest||!nonempty(guest.payload)||(guest.accountId!==null&&guest.accountId!==accountId))return null;
  const bound={...guest,accountId},marker=JSON.stringify(bound);
  durablePut(guestKey(guest.id),marker);
  if(durableGet(guestKey(guest.id))!==marker)throw new AccountDraftBrowserError('unavailable');
  if(durablePut(key,marker)&&durableGet(key)===marker&&durableGet(guestKey(guest.id))===marker)forgetGuest(guest.id);
  return bound;
}
export async function importGuestAccountDraft(accountId:string,signal?:AbortSignal,requestedId?:string):Promise<AccountDraft|null>{
  if(signal?.aborted)throw new AccountDraftBrowserError('unavailable');
  const locks=guestLocks();
  const claim=async()=>{
    const pending=parseGuestDraft(durableGet(boundGuestKey(accountId)));
    if(pending?.accountId===accountId)return claimGuestImport(accountId,requestedId);
    const intentRaw=requestedId?null:get(storage('sessionStorage'),GUEST_INTENT_KEY);
    const intent=parseGuestDraft(intentRaw);
    const candidate=requestedId?readGuest(requestedId):selectedGuest()??(intentRaw?null:promoteLegacySession()??allGuests().find(d=>d.accountId===accountId));
    if(intentRaw&&(!intent||!candidate||candidate.id!==intent.id||candidate.accountId!==null||!same(candidate.payload,intent.payload)))
      throw new AccountDraftBrowserError('conflict');
    if(!candidate||(candidate.accountId!==null&&candidate.accountId!==accountId))return null;
    const claimExact=()=>{
      if(signal?.aborted)throw new AccountDraftBrowserError('unavailable');
      const current=readGuest(candidate.id);
      if(intent&&(!current||current.accountId!==null||!same(current.payload,intent.payload)))throw new AccountDraftBrowserError('conflict');
      return claimGuestImport(accountId,candidate.id);
    };
    if(!locks)return claimExact();
    return locks.request(guestEditorLock(candidate.id),{ifAvailable:true},lock=>{
      if(!lock)throw new AccountDraftBrowserError('conflict');
      return claimExact();
    });
  };
  const draft=locks?await locks.request('ib:custom-guest-import',{...(signal?{signal}:{})},claim):await claim();
  if(!draft){if(requestedId)throw new AccountDraftBrowserError('not_found');return null;}
  if(signal?.aborted)throw new AccountDraftBrowserError('unavailable');
  const key=boundGuestKey(accountId),marker=JSON.stringify(draft);
  function clearExact(){
    if(durableGet(key)===marker)durableRemove(key);
    if(durableGet(guestKey(draft!.id))===marker)forgetGuest(draft!.id);
  }
  try{
    const result=await writeBrowserAccountDraft(accountId,draft.id,0,draft.payload,signal);
    if((result.kind==='saved'&&(result.revision!==1||!same(result.payload,draft.payload)))||(result.kind==='issued'&&result.revision!==1))throw new AccountDraftBrowserError('conflict');
    if(!signal?.aborted){
      clearExact();
      // An explicit library choice supersedes an earlier stale tab selection.
      if(requestedId)clearGuestSelection();
    }
    return result;
  }catch(error){
    // Never overwrite or silently reassign a bound draft. A rejected exact
    // retry becomes explicit local recovery under the original account.
    if(!signal?.aborted&&error instanceof AccountDraftBrowserError&&(error.kind==='conflict'||error.kind==='not_found')){
      const blank:CustomLineupDraft={title:'',slots:Array.from({length:9},()=>null),strikeLimit:3};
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
