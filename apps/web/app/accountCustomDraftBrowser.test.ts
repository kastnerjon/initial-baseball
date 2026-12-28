import {describe,expect,it,vi} from 'vitest';
import {createAccountDraftSaveQueue,reconcileDraftRecovery,withAccountDraftDeadline,loadDraftRecovery,persistDraftRecovery,clearDraftRecovery,listDraftRecoveries,loadDurableGuestDraft,saveDurableGuestDraft,beginDurableGuestDraft,listDurableGuestDrafts,importGuestAccountDraft,type DraftRecovery} from './accountCustomDraftBrowser';
import {decodeAccountDraft,parseAccountDraftSave,type SavedAccountDraft} from './accountCustomDraft';
import {withDraftVisibility} from './admin/custom-nine/customLineupDraftSession';
const id='123e4567-e89b-42d3-a456-426614174000';
const p=(title:string)=>({title,slots:[null,null,null],strikeLimit:3 as const});
const saved=(revision:number,title:string):SavedAccountDraft=>({kind:'saved',id,revision,updatedAt:'2026-12-23T20:00:00Z',payload:p(title)});
describe('account draft save queue',()=>{
  it('retries the exact lost-ack payload before later edits',async()=>{
    const initial:DraftRecovery={revision:1,base:p('Old'),current:p('First'),pending:null};
    const write=vi.fn().mockRejectedValueOnce(new Error('lost ack')).mockResolvedValueOnce(saved(2,'First')).mockResolvedValueOnce(saved(3,'Latest'));
    const q=createAccountDraftSaveQueue(initial,write,()=>{});
    await expect(q.flush()).rejects.toThrow('lost ack');
    q.update(p('Latest'));await q.flush();
    expect(write.mock.calls).toEqual([[1,p('First')],[1,p('First')],[2,p('Latest')]]);
    expect(q.dirty()).toBe(false);expect(q.snapshot().revision).toBe(3);
  });
  it('serializes concurrent flushes and newer edits',async()=>{
    let finish:(draft:SavedAccountDraft)=>void=()=>{};
    const write=vi.fn().mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce(saved(3,'Second'));
    const q=createAccountDraftSaveQueue({revision:1,base:p('Old'),current:p('First'),pending:null},write,()=>{});
    const a=q.flush();q.update(p('Second'));const b=q.flush();expect(a).toBe(b);
    finish(saved(2,'First'));await a;
    expect(write.mock.calls).toEqual([[1,p('First')],[2,p('Second')]]);
  });
  it('recovers an acknowledged-but-lost write, and flags unrelated newer revisions',()=>{
    const local={revision:1,base:p('Old'),current:p('Latest'),pending:{revision:1,payload:p('First')}};
    expect(reconcileDraftRecovery(saved(2,'First'),local)).toEqual({recovery:{revision:2,base:p('First'),current:p('Latest'),pending:null},conflict:false});
    const conflict=reconcileDraftRecovery(saved(3,'Other device'),local);
    expect(conflict).toEqual({recovery:local,conflict:true});
    expect(reconcileDraftRecovery(saved(3,'Other device'),conflict!.recovery)?.conflict).toBe(true);
    expect(reconcileDraftRecovery({kind:'issued',puzzleId:'custom-lineup-v2-'+id,revision:2},local)).toEqual({recovery:local,conflict:true});
  });
});

it('aborts a stalled operation, including a pending response body, and permits another request',async()=>{
  vi.useFakeTimers();
  try{
    let received:AbortSignal|undefined;
    const pending=withAccountDraftDeadline(signal=>new Promise<string>((_,reject)=>{
      received=signal;signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});
    }),undefined,25);
    const check=expect(pending).rejects.toThrow('aborted');
    await vi.advanceTimersByTimeAsync(25);await check;
    expect(received?.aborted).toBe(true);
    expect(await withAccountDraftDeadline(async()=> 'ok',undefined,25)).toBe('ok');
    expect(vi.getTimerCount()).toBe(0);
  }finally{vi.useRealTimers();}
});
it('adopts only a newer clean server version and never silently replaces pending edits',()=>{
  const q=createAccountDraftSaveQueue({revision:1,base:p('Old'),current:p('Old'),pending:null},vi.fn(),()=>{});
  expect(q.adoptClean(saved(2,'Other device'))).toBe(true);
  expect(q.snapshot().current).toEqual(p('Other device'));
  q.update(p('Unsaved local'));
  expect(q.adoptClean(saved(3,'Newer remote'))).toBe(false);
  expect(q.snapshot().current).toEqual(p('Unsaved local'));
});

function memoryStorage(){
  const values=new Map<string,string>();
  return {get length(){return values.size;},key(i:number){return [...values.keys()][i]??null;},
    getItem(key:string){return values.get(key)??null;},setItem(key:string,value:string){values.set(key,value);},
    removeItem(key:string){values.delete(key);}};
}
const editor1='123e4567-e89b-42d3-a456-426614174001';
const editor2='123e4567-e89b-42d3-a456-426614174002';
it('keeps separate editor recovery across tab closure, without exposing another account',()=>{
  vi.stubGlobal('localStorage',memoryStorage());vi.stubGlobal('sessionStorage',memoryStorage());
  try{
    const first={revision:0,base:p(''),current:p('One'),pending:null};
    const second={revision:1,base:p('One'),current:p('Two'),pending:{revision:1,payload:p('Two')}};
    expect(persistDraftRecovery('owner',id,editor1,first)).toBe(true);
    expect(persistDraftRecovery('owner',id,editor2,second)).toBe(true);
    // New tab, same browser local storage.
    vi.stubGlobal('sessionStorage',memoryStorage());
    expect(loadDraftRecovery('owner',id,editor1)).toEqual(first);
    expect(loadDraftRecovery('owner',id,editor2)).toEqual(second);
    expect(listDraftRecoveries('owner').map(d=>d.title)).toEqual(['One','Two']);
    expect(listDraftRecoveries('other')).toEqual([]);
    expect(loadDraftRecovery('other',id,editor2)).toBeNull();
    clearDraftRecovery('owner',id,editor1);
    expect(listDraftRecoveries('owner').map(d=>d.title)).toEqual(['Two']);
    expect(persistDraftRecovery('owner',id,editor2,{revision:2,base:p('Two'),current:p('Two'),pending:null})).toBe(true);
    expect(listDraftRecoveries('owner')).toEqual([]);
  }finally{vi.unstubAllGlobals();}
});
it('restores a guest after closing a tab, binds import before the network and retries the same ID only for the owner',async()=>{
  vi.stubGlobal('localStorage',memoryStorage());vi.stubGlobal('sessionStorage',memoryStorage());
  const write=vi.fn().mockRejectedValueOnce(new Error('lost reply')).mockResolvedValueOnce(Response.json(saved(1,'Guest')));
  vi.stubGlobal('fetch',write);
  try{
    expect(saveDurableGuestDraft(id,p('Guest'),false)).toEqual({stored:true,durable:true});
    vi.stubGlobal('sessionStorage',memoryStorage());
    expect(loadDurableGuestDraft()).toEqual({id,payload:p('Guest')});
    await expect(importGuestAccountDraft('other')).resolves.toBeNull();
    expect(write).not.toHaveBeenCalled();
    // Explicitly resume the local record before signing in.
    expect(saveDurableGuestDraft(id,p('Guest'),true).durable).toBe(true);
    await expect(importGuestAccountDraft('owner')).rejects.toThrow('lost reply');
    expect(loadDurableGuestDraft()).toBeNull();
    await expect(importGuestAccountDraft('other')).resolves.toBeNull();
    expect(write).toHaveBeenCalledTimes(1);
    await expect(importGuestAccountDraft('owner')).resolves.toEqual(saved(1,'Guest'));
    expect(write.mock.calls.map(c=>JSON.parse(c[1].body))).toEqual([{id,revision:0,payload:p('Guest')},{id,revision:0,payload:p('Guest')}]);
    expect(loadDurableGuestDraft()).toBeNull();
    expect(saveDurableGuestDraft(id,p('Stale guest edit'),true).durable).toBe(false);
    expect(loadDurableGuestDraft()).toBeNull();
  }finally{vi.unstubAllGlobals();}
});
it('keeps a failed import owner-scoped while a new guest can draft, and converts a remote revision conflict to recovery',async()=>{
  vi.stubGlobal('localStorage',memoryStorage());vi.stubGlobal('sessionStorage',memoryStorage());
  const write=vi.fn().mockRejectedValueOnce(new Error('lost reply')).mockResolvedValueOnce(Response.json({error:'conflict'},{status:409}));
  vi.stubGlobal('fetch',write);
  try{
    expect(saveDurableGuestDraft(id,p('First guest'),false).durable).toBe(true);
    await expect(importGuestAccountDraft('owner')).rejects.toThrow('lost reply');
    expect(loadDurableGuestDraft()).toBeNull();
    await expect(importGuestAccountDraft('other')).resolves.toBeNull();
    expect(saveDurableGuestDraft(editor2,p('New guest'),false).durable).toBe(true);
    await expect(importGuestAccountDraft('owner')).rejects.toThrow('conflict');
    expect(loadDurableGuestDraft()).toEqual({id:editor2,payload:p('New guest')});
    expect(listDraftRecoveries('owner').map(d=>d.title)).toEqual(['First guest']);
    expect(listDraftRecoveries('other')).toEqual([]);
    expect(reconcileDraftRecovery(saved(3,'Remote version'),loadDraftRecovery('owner',id,id))?.conflict).toBe(true);
    expect(write).toHaveBeenCalledTimes(2);
  }finally{vi.unstubAllGlobals();}
});
it('does not discard pending local changes when another device has issued the draft',async()=>{
  const initial={revision:2,base:p('Saved'),current:p('New edits'),pending:null};
  const q=createAccountDraftSaveQueue(initial,vi.fn().mockResolvedValue({kind:'issued',puzzleId:'custom-lineup-v2-'+id,revision:2}),()=>{});
  await expect(q.flush()).rejects.toThrow('conflict');
  expect(q.dirty()).toBe(true);
  expect(q.snapshot().current).toEqual(p('New edits'));
});
it('reports unavailable durable storage rather than claiming browser persistence',()=>{
  vi.stubGlobal('localStorage',{...memoryStorage(),setItem(){throw new Error('storage blocked');}});
  vi.stubGlobal('sessionStorage',memoryStorage());
  try{
    const pending={revision:0,base:p(''),current:p('Unsaved'),pending:null};
    expect(persistDraftRecovery('owner',id,editor1,pending)).toBe(false);
    expect(loadDraftRecovery('owner',id,editor1)).toEqual(pending);
  }finally{vi.unstubAllGlobals();}
});

function guestLockFixture(){
  const held=new Set<string>();
  return {locks:{async request<T>(name:string,options:{ifAvailable?:boolean},callback:(lock:unknown|null)=>T|Promise<T>):Promise<T>{
    if(held.has(name)){if(options.ifAvailable)return callback(null);throw Error('unexpected waiting lock');}
    held.add(name);try{return await callback({name});}finally{held.delete(name);}
  }}};
}
it('reuses one guest ID on repeated reopen, reload and sequential edit',async()=>{
  vi.stubGlobal('navigator',guestLockFixture());
  vi.stubGlobal('localStorage',memoryStorage());vi.stubGlobal('sessionStorage',memoryStorage());
  try{
    expect(saveDurableGuestDraft(id,p('Guest'),false).durable).toBe(true);
    for(let i=0;i<5;i++){
      vi.stubGlobal('sessionStorage',memoryStorage());
      const editor=await beginDurableGuestDraft();
      expect(editor.id).toBe(id);expect(editor.payload).toEqual(p('Guest'));
      editor.save(p('Guest'));editor.close();await Promise.resolve();
      expect(listDurableGuestDrafts()).toEqual([{id,title:'Guest'}]);
    }
    const editor=await beginDurableGuestDraft();editor.save(p('Edited'));editor.close();await Promise.resolve();
    expect(listDurableGuestDrafts()).toEqual([{id,title:'Edited'}]);
  }finally{vi.unstubAllGlobals();}
});
it('isolates live guest editors, but forks only on a real change',async()=>{
  const first=memoryStorage(),second=memoryStorage();
  vi.stubGlobal('navigator',guestLockFixture());vi.stubGlobal('localStorage',memoryStorage());vi.stubGlobal('sessionStorage',first);
  try{
    const settings={title:'',slots:Array.from({length:9},()=>null),strikeLimit:1 as const};
    expect(saveDurableGuestDraft(id,settings,false).durable).toBe(true);
    const original=await beginDurableGuestDraft();expect(original.id).toBe(id);
    vi.stubGlobal('sessionStorage',second);
    const copy=await beginDurableGuestDraft();
    expect(copy.id).not.toBe(id);expect(copy.payload).toEqual(settings);
    copy.save(settings);expect(listDurableGuestDrafts()).toHaveLength(1);
    copy.save(p('Second tab'));expect(copy.durable).toBe(true);
    vi.stubGlobal('sessionStorage',first);
    original.save(p('First tab'));
    expect(listDurableGuestDrafts().map(d=>d.title).sort()).toEqual(['First tab','Second tab']);
    original.close();copy.close();
  }finally{vi.unstubAllGlobals();}
});
it('falls back to lazy isolated copies without Web Locks and never recreates an unchanged stale editor',async()=>{
  vi.stubGlobal('navigator',{});vi.stubGlobal('localStorage',memoryStorage());vi.stubGlobal('sessionStorage',memoryStorage());
  try{
    expect(saveDurableGuestDraft(id,p('Guest'),false).durable).toBe(true);
    const editor=await beginDurableGuestDraft();editor.save(p('Guest'));
    expect(listDurableGuestDrafts()).toHaveLength(1);
    editor.save(p('Changed'));expect(listDurableGuestDrafts()).toHaveLength(2);
    editor.close();editor.save(p('Changed'));expect(listDurableGuestDrafts()).toHaveLength(2);
  }finally{vi.unstubAllGlobals();}
});
it('adopts an unchanged contending editor only after the original releases its exact draft',async()=>{
  vi.stubGlobal('navigator',guestLockFixture());vi.stubGlobal('localStorage',memoryStorage());
  const first=memoryStorage(),second=memoryStorage();
  vi.stubGlobal('sessionStorage',first);
  const write=vi.fn().mockResolvedValue(Response.json(saved(1,'Guest')));
  vi.stubGlobal('fetch',write);
  try{
    saveDurableGuestDraft(id,p('Guest'),false);
    const original=await beginDurableGuestDraft();
    vi.stubGlobal('sessionStorage',second);
    const contender=await beginDurableGuestDraft();
    contender.save(p('Guest'));
    expect(listDurableGuestDrafts()).toEqual([{id,title:'Guest'}]);
    contender.close();await Promise.resolve();
    await expect(importGuestAccountDraft('owner')).rejects.toThrow('conflict');
    expect(write).not.toHaveBeenCalled();
    original.close();await Promise.resolve();
    await expect(importGuestAccountDraft('owner')).resolves.toEqual(saved(1,'Guest'));
    expect(write).toHaveBeenCalledTimes(1);
    expect(listDurableGuestDrafts()).toEqual([]);
  }finally{vi.unstubAllGlobals();}
});
it('does not adopt a contending editor\u2019s source after the other editor changes or binds it',async()=>{
  vi.stubGlobal('navigator',guestLockFixture());vi.stubGlobal('localStorage',memoryStorage());
  const first=memoryStorage(),second=memoryStorage();
  vi.stubGlobal('sessionStorage',first);
  const write=vi.fn().mockResolvedValue(Response.json(saved(1,'Changed')));
  vi.stubGlobal('fetch',write);
  try{
    saveDurableGuestDraft(id,p('Guest'),false);
    const original=await beginDurableGuestDraft();
    vi.stubGlobal('sessionStorage',second);
    const contender=await beginDurableGuestDraft();
    contender.close();
    vi.stubGlobal('sessionStorage',first);
    original.save(p('Changed'));original.close();await Promise.resolve();
    vi.stubGlobal('sessionStorage',second);
    await expect(importGuestAccountDraft('other')).rejects.toThrow('conflict');
    expect(write).not.toHaveBeenCalled();
    vi.stubGlobal('sessionStorage',first);
    await expect(importGuestAccountDraft('owner')).resolves.toEqual(saved(1,'Changed'));
    vi.stubGlobal('sessionStorage',second);
    await expect(importGuestAccountDraft('other')).rejects.toThrow('conflict');
    expect(write).toHaveBeenCalledTimes(1);
  }finally{vi.unstubAllGlobals();}
});
it('retains exact implicit adoption without Web Locks when the source has not changed',async()=>{
  vi.stubGlobal('navigator',{});vi.stubGlobal('localStorage',memoryStorage());vi.stubGlobal('sessionStorage',memoryStorage());
  const write=vi.fn().mockResolvedValue(Response.json(saved(1,'Guest')));
  vi.stubGlobal('fetch',write);
  try{
    saveDurableGuestDraft(id,p('Guest'),false);
    const editor=await beginDurableGuestDraft();
    editor.save(p('Guest'));editor.close();
    expect(listDurableGuestDrafts()).toHaveLength(1);
    await expect(importGuestAccountDraft('owner')).resolves.toEqual(saved(1,'Guest'));
    expect(write).toHaveBeenCalledTimes(1);
  }finally{vi.unstubAllGlobals();}
});
it('reacquires a restored editor lease without copying, but preserves divergent stale edits',async()=>{
  vi.stubGlobal('navigator',guestLockFixture());vi.stubGlobal('localStorage',memoryStorage());
  const first=memoryStorage(),second=memoryStorage();
  vi.stubGlobal('sessionStorage',first);
  try{
    saveDurableGuestDraft(id,p('Guest'),false);
    const editor=await beginDurableGuestDraft();
    editor.close();await Promise.resolve();await editor.resume();
    editor.save(p('Restored'));
    expect(editor.id).toBe(id);
    expect(listDurableGuestDrafts()).toEqual([{id,title:'Restored'}]);
    editor.close();await Promise.resolve();
    vi.stubGlobal('sessionStorage',second);
    const another=await beginDurableGuestDraft();another.save(p('Other edit'));another.close();await Promise.resolve();
    vi.stubGlobal('sessionStorage',first);
    await editor.resume();editor.save(p('Restored'));
    const write=vi.fn();vi.stubGlobal('fetch',write);
    await expect(importGuestAccountDraft('owner')).rejects.toThrow('conflict');
    expect(write).not.toHaveBeenCalled();
    expect(listDurableGuestDrafts()).toEqual([{id,title:'Other edit'}]);
    editor.save(p('Divergent edit'));
    expect(listDurableGuestDrafts().map(d=>d.title).sort()).toEqual(['Divergent edit','Other edit']);
    editor.close();
  }finally{vi.unstubAllGlobals();}
});
it('refuses to claim another live editor, then permits exact import after release',async()=>{
  vi.stubGlobal('navigator',guestLockFixture());vi.stubGlobal('localStorage',memoryStorage());vi.stubGlobal('sessionStorage',memoryStorage());
  const write=vi.fn().mockResolvedValue(Response.json(saved(1,'Guest')));
  vi.stubGlobal('fetch',write);
  try{
    expect(saveDurableGuestDraft(id,p('Guest'),false).durable).toBe(true);
    const editor=await beginDurableGuestDraft();
    await expect(importGuestAccountDraft('owner',undefined,id)).rejects.toThrow('conflict');
    expect(write).not.toHaveBeenCalled();
    editor.close();await Promise.resolve();
    await expect(importGuestAccountDraft('owner',undefined,id)).resolves.toEqual(saved(1,'Guest'));
    editor.save(p('Guest'));expect(listDurableGuestDrafts()).toEqual([]);
    editor.save(p('New edit'));expect(listDurableGuestDrafts().map(d=>d.title)).toEqual(['New edit']);
  }finally{vi.unstubAllGlobals();}
});

it('explicitly adopts an unbound browser copy after tab closure and does not claim it for another account',async()=>{
  vi.stubGlobal('localStorage',memoryStorage());vi.stubGlobal('sessionStorage',memoryStorage());
  const write=vi.fn().mockRejectedValueOnce(new Error('lost reply')).mockResolvedValueOnce(Response.json(saved(1,'Guest')));
  vi.stubGlobal('fetch',write);
  try{
    expect(saveDurableGuestDraft(id,p('Guest'),false).durable).toBe(true);
    vi.stubGlobal('sessionStorage',memoryStorage());
    await expect(importGuestAccountDraft('owner')).resolves.toBeNull();
    await expect(importGuestAccountDraft('owner',undefined,id)).rejects.toThrow('lost reply');
    await expect(importGuestAccountDraft('other',undefined,id)).rejects.toThrow('not_found');
    await expect(importGuestAccountDraft('owner',undefined,id)).resolves.toEqual(saved(1,'Guest'));
    expect(write.mock.calls.map(c=>c[1].headers['x-expected-account-id'])).toEqual(['owner','owner']);
    expect(listDurableGuestDrafts()).toEqual([]);
  }finally{vi.unstubAllGlobals();}
});

it('pins normal selections before pagehide and allows an explicit newer browser choice',async()=>{
  const first=memoryStorage(),second=memoryStorage();
  vi.stubGlobal('navigator',guestLockFixture());vi.stubGlobal('localStorage',memoryStorage());vi.stubGlobal('sessionStorage',first);
  const write=vi.fn().mockResolvedValue(Response.json(saved(1,'Newer')));vi.stubGlobal('fetch',write);
  try{
    expect(saveDurableGuestDraft(id,p('Original'),false).durable).toBe(true);
    // The original document disappears without pagehide. A second editor
    // subsequently updates the same logical draft while its old intent remains.
    vi.stubGlobal('sessionStorage',second);
    const later=await beginDurableGuestDraft();later.save(p('Newer'));later.close();await Promise.resolve();
    vi.stubGlobal('sessionStorage',first);
    await expect(importGuestAccountDraft('owner')).rejects.toThrow('conflict');
    expect(write).not.toHaveBeenCalled();
    await expect(importGuestAccountDraft('owner',undefined,id)).resolves.toEqual(saved(1,'Newer'));
    await expect(importGuestAccountDraft('owner')).resolves.toBeNull();
    expect(write).toHaveBeenCalledTimes(1);
    expect(listDurableGuestDrafts()).toEqual([]);
  }finally{vi.unstubAllGlobals();}
});

it('keeps an Unlisted choice through subsequent edits, recovery, conflict copies and clean refresh',async()=>{
  vi.stubGlobal('localStorage',memoryStorage());vi.stubGlobal('sessionStorage',memoryStorage());
  try{
    const initial=p('Initial');
    const first=withDraftVisibility(initial,false);
    const edited=withDraftVisibility(p('Edited'),!first.unlisted);
    const write=vi.fn().mockRejectedValueOnce(new Error('lost response'));
    const q=createAccountDraftSaveQueue({revision:1,base:initial,current:initial,pending:null},write,
      value=>persistDraftRecovery('owner',id,editor1,value));
    q.update(first);
    await expect(q.flush()).rejects.toThrow('lost response');
    q.update(edited);
    const local=loadDraftRecovery('owner',id,editor1);
    expect(local?.pending?.payload.unlisted).toBe(true);
    const recovered=reconcileDraftRecovery({...saved(2,'Initial'),payload:first},local);
    expect(recovered?.conflict).toBe(false);
    expect(recovered?.recovery.current).toEqual({...p('Edited'),unlisted:true});
    const conflict=reconcileDraftRecovery(saved(3,'Another tab'),local);
    expect(conflict?.conflict).toBe(true);
    const copy=parseAccountDraftSave({id:editor2,revision:0,payload:conflict?.recovery.current});
    expect(copy?.payload.unlisted).toBe(true);
    const resumed=decodeAccountDraft({...saved(4,'Edited'),payload:copy?.payload},id);
    if(resumed?.kind!=='saved')throw new Error('Missing draft');
    const fresh=createAccountDraftSaveQueue({revision:1,base:initial,current:initial,pending:null},write,()=>{});
    expect(fresh.adoptClean(resumed)).toBe(true);
    expect(fresh.snapshot().current.unlisted).toBe(true);
    fresh.update(withDraftVisibility(fresh.snapshot().current,true));
    expect(fresh.dirty()).toBe(true);
    expect(fresh.snapshot().current).toEqual(p('Edited'));
    expect(parseAccountDraftSave({id,revision:1,payload:{...edited,unlisted:false}})).toBeNull();
  }finally{vi.unstubAllGlobals();}
});
