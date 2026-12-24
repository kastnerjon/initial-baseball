import {describe,expect,it,vi} from 'vitest';
import {createAccountDraftSaveQueue,reconcileDraftRecovery,type DraftRecovery} from './accountCustomDraftBrowser';
import type {SavedAccountDraft} from './accountCustomDraft';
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
    expect(reconcileDraftRecovery({kind:'issued',puzzleId:'custom-lineup-v2-'+id},local)).toBeNull();
  });
});
