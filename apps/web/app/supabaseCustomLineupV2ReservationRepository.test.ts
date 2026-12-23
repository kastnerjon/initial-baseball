import { describe,expect,it,vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
vi.mock('server-only',()=>({}));
import {createSupabaseCustomLineupV2ReservationRepository,markCustomLineupV2CreatorSeen}
  from './supabaseCustomLineupV2ReservationRepository';
import {decodeCustomLineupV2AttemptRow,normalizeCustomNineAttemptFacts} from './customNineAttemptRowCodec';

const ID='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const DIGEST='a'.repeat(64),TOKEN='signed.initial.token';
const DATE='2026-10-14T12:00:00Z';
const KEY={challengeId:ID,browserKeyDigest:DIGEST};
const row=()=>({challenge_id:ID,browser_key_digest:DIGEST,
 attempt_id:'123e4567-e89b-42d3-a456-426614174010',
 revision:0,current_progression_token:TOKEN,terminal_at_bats:[],
 status:'active',completed_at:null,created_at:DATE,updated_at:DATE,creator_seen:false});
function fakeDb(){
 const map=new Map<string,Record<string,unknown>>();
 const from=vi.fn((_table:string)=>({
  insert:(payload:Record<string,unknown>)=>({select:()=>({single:async()=>{
    const key=String(payload.challenge_id)+':'+String(payload.browser_key_digest);
    if(map.has(key))return {data:null,error:{code:'23505'}};
    const value={...payload,created_at:DATE,updated_at:DATE};
    map.set(key,value);return {data:value,error:null};
  }})}),
  select:()=>{const values:Record<string,unknown>={};const builder={
    eq:(k:string,v:unknown)=>{values[k]=v;return builder;},
    maybeSingle:async()=>({data:[...map.values()].find(r=>Object.entries(values).every(([k,v])=>r[k]===v))??null,error:null}),
  };return builder;},
 }));
 return {client:{from} as unknown as SupabaseClient,from,map};
}
describe('private Custom v2 creator provenance adapter',()=>{
 it('updates only a validated attempt digest with a sticky true marker',async()=>{
   const maybeSingle=vi.fn().mockResolvedValue({data:{creator_seen:true},error:null});
   const select=vi.fn().mockReturnValue({maybeSingle});
   const eq=vi.fn().mockReturnThis();
   const update=vi.fn().mockReturnValue({eq,select});
   const from=vi.fn().mockReturnValue({update});
   const client={from} as unknown as SupabaseClient;
   await expect(markCustomLineupV2CreatorSeen(client,KEY)).resolves.toBeUndefined();
   expect(from).toHaveBeenCalledWith('custom_nine_attempt_states');
   expect(update).toHaveBeenCalledWith({creator_seen:true});
   expect(eq).toHaveBeenCalledWith('challenge_id',ID);
   expect(eq).toHaveBeenCalledWith('browser_key_digest',DIGEST);
   expect(select).toHaveBeenCalledWith('creator_seen');
   maybeSingle.mockResolvedValueOnce({data:null,error:null});
   await expect(markCustomLineupV2CreatorSeen(client,KEY)).resolves.toBeUndefined();
   for (const result of [
     {data:{creator_seen:false},error:null},
     {data:{creator_seen:'true'},error:null},
     {data:null,error:{message:'PRIVATE SQL'}},
   ]) {
     maybeSingle.mockResolvedValueOnce(result);
     await expect(markCustomLineupV2CreatorSeen(client,KEY))
       .rejects.toMatchObject({kind:'query',message:expect.not.stringContaining('PRIVATE SQL')});
   }
   const before=from.mock.calls.length;
   await expect(markCustomLineupV2CreatorSeen(client,{...KEY,browserKeyDigest:'bad'}))
     .rejects.toMatchObject({kind:'invalid-row'});
   expect(from).toHaveBeenCalledTimes(before);
   const failing={from:()=>{throw Error('PRIVATE PROVIDER')}} as unknown as SupabaseClient;
   await expect(markCustomLineupV2CreatorSeen(failing,KEY))
     .rejects.toMatchObject({kind:'query',message:expect.not.stringContaining('PRIVATE PROVIDER')});
 });
});

describe('Custom v2 private attempt reservation and exact N row decoder',()=>{
 it.each([1,5,9,10])('reserves first immutable N=%i attempt with concurrent loser observing winner',async n=>{
   const db=fakeDb(),repo=createSupabaseCustomLineupV2ReservationRepository(db.client,n);
   const a=await repo.getOrCreate(KEY,TOKEN),b=await repo.getOrCreate(KEY,'other.initial.token');
   expect(a.status).toBe('inserted');expect(b.status).toBe('existing');
   expect(a.state.attemptId).toBe(b.state.attemptId);
   expect(b.state.currentProgressionToken).toBe(TOKEN);
   expect((await repo.getByKey(KEY))?.status).toBe('active');
   expect(db.map.size).toBe(1);
   expect(db.from).toHaveBeenCalledWith('custom_nine_attempt_states');
 });
 it('rejects malformed, v1, wrong length and early completion records',()=>{
   const current=row();
   expect(decodeCustomLineupV2AttemptRow(current,10).revision).toBe(0);
   for(const change of [
     {challenge_id:'custom-nine-v1-123e4567-e89b-42d3-a456-426614174000'},
     {revision:-1},{browser_key_digest:'b'.repeat(63)},
     {terminal_at_bats:[{pitchNumber:2,initials:'P2',outcome:'HR',hintsRevealed:0,wrongGuesses:0,resolution:'correct'}]},
     {status:'completed',completed_at:DATE},
     {status:'active',completed_at:DATE},
     {current_progression_token:''},
   ])expect(()=>decodeCustomLineupV2AttemptRow({...current,...change},10)).toThrow();
   expect(()=>decodeCustomLineupV2AttemptRow(current,11)).toThrow();
   expect(()=>decodeCustomLineupV2AttemptRow(current,0)).toThrow();
 });
 it('returns missing, rejects provider failures and malformed IDs before DB access',async()=>{
   const db=fakeDb(),repo=createSupabaseCustomLineupV2ReservationRepository(db.client,5);
   await expect(repo.getByKey(KEY)).resolves.toBeNull();
   await expect(repo.getOrCreate({challengeId:'bad',browserKeyDigest:DIGEST},TOKEN))
     .rejects.toMatchObject({kind:'invalid-row'});
   expect(db.map.size).toBe(0);
   const failing={from:()=>{throw Error('PRIVATE_KEY')}} as unknown as SupabaseClient;
   await expect(createSupabaseCustomLineupV2ReservationRepository(failing,5).getByKey(KEY))
     .rejects.toMatchObject({kind:'query',message:expect.not.stringContaining('PRIVATE_KEY')});
 });
});


describe('v2 hint-only revision CAS', () => {
 it.each([1,5,9,10])('serializes one hint winner for N=%i without changing terminal facts',async n=>{
  const data=row(),key=KEY;
  let current={...data};
  const update=vi.fn((payload:Record<string,unknown>)=>{
    const predicates:Record<string,unknown>={};
    const builder={
      eq:(k:string,v:unknown)=>{predicates[k]=v;return builder;},
      select:()=>({maybeSingle:async()=>{
        if(!Object.entries(predicates).every(([k,v])=>(current as Record<string,unknown>)[k]===v))
          return {data:null,error:null};
        current={...current,...payload};
        return {data:{...current},error:null};
      }}),
    };return builder;
  });
  const client={from:()=>({update})} as unknown as SupabaseClient;
  const repo=createSupabaseCustomLineupV2ReservationRepository(client,n);
  const expected=decodeCustomLineupV2AttemptRow(data,n);
  const results=await Promise.all([
    repo.advanceHint(expected,'next.signed.token',2),repo.advanceHint(expected,'other.signed.token',2),
  ]);
  expect(results.map(result=>result.status).sort()).toEqual(['advanced','conflict']);
  expect(current.revision).toBe(3);
  expect(current.status).toBe('active');
  expect(current.terminal_at_bats).toEqual([]);
  expect(current.completed_at).toBeNull();
  expect(update).toHaveBeenCalledTimes(2);
 });
 it('rejects invalid expected state and identical successor before provider writes',async()=>{
  const update=vi.fn();
  const repo=createSupabaseCustomLineupV2ReservationRepository(
    {from:()=>({update})} as unknown as SupabaseClient,5);
  const expected=decodeCustomLineupV2AttemptRow(row(),5);
  await expect(repo.advanceHint(expected,TOKEN)).rejects.toMatchObject({kind:'invalid-row'});
  await expect(repo.advanceHint({...expected,revision:-1},'next')).rejects.toMatchObject({kind:'invalid-row'});
  for(const extra of [-1,5,1.5,NaN,Infinity])
    await expect(repo.advanceHint(expected,'next',extra)).rejects.toMatchObject({kind:'invalid-row'});
  await expect(repo.advanceHint({...expected,revision:Number.MAX_SAFE_INTEGER-1},'next',1))
    .rejects.toMatchObject({kind:'invalid-row'});
  expect(update).not.toHaveBeenCalled();
 });
});

describe('v2 sticky creator exclusion at the mutation boundary',()=>{
 it('rejects a creator mark that wins after the original read, for hints and terminal actions',async()=>{
  const before=decodeCustomLineupV2AttemptRow(row(),3);
  const current={...row(),creator_seen:true} as Record<string,unknown>;
  const update=vi.fn((_payload:Record<string,unknown>)=>{
   const predicates:Record<string,unknown>={};
   const builder={eq:(key:string,value:unknown)=>{predicates[key]=value;return builder;},
    select:()=>({maybeSingle:async()=>{
     expect(predicates.creator_seen).toBe(false);
     return {data:Object.entries(predicates).every(([key,value])=>current[key]===value)?current:null,error:null};
    }})};return builder;
  });
  const repo=createSupabaseCustomLineupV2ReservationRepository(
   {from:()=>({update})} as unknown as SupabaseClient,3);
  const fact={pitchNumber:1,initials:'P1',outcome:'HR' as const,
   hintsRevealed:0 as const,wrongGuesses:0 as const,resolution:'correct' as const};
  await expect(repo.advanceHint(before,'signed.next')).resolves.toEqual({status:'conflict'});
  await expect(repo.advanceTerminal(before,'signed.next',fact)).resolves.toEqual({status:'conflict'});
  const marked={...before,creatorSeen:true as const};
  await expect(repo.advanceHint(marked,'signed.next')).resolves.toEqual({status:'conflict'});
  await expect(repo.advanceTerminal(marked,'signed.next',fact)).resolves.toEqual({status:'conflict'});
  expect(update).toHaveBeenCalledTimes(2);
 });
});

describe('v2 exact-N terminal CAS',()=>{
 it.each([1,5,9,10])('appends exactly one terminal fact for N=%i; completes only at N',async n=>{
  const data=row();
  let current={...data} as Record<string,unknown>;
  const update=vi.fn((payload:Record<string,unknown>)=>{
   const predicates:Record<string,unknown>={};
   const builder={eq:(k:string,v:unknown)=>{predicates[k]=v;return builder;},
    select:()=>({maybeSingle:async()=>{
     if(!Object.entries(predicates).every(([k,v])=>current[k]===v))
       return {data:null,error:null};
     current={...current,...payload};return {data:{...current},error:null};
    }})};return builder;
  });
  const repo=createSupabaseCustomLineupV2ReservationRepository(
    {from:()=>({update})} as unknown as SupabaseClient,n);
  const expected=decodeCustomLineupV2AttemptRow(data,n);
  const fact={pitchNumber:1,initials:'P1',outcome:'2B' as const,
    hintsRevealed:2 as const,wrongGuesses:0 as const,resolution:'correct' as const};
  await expect(repo.advanceTerminal(expected,'signed.invalid.successor',fact,3))
    .rejects.toMatchObject({kind:'invalid-row'});
  const pair=await Promise.all([
    repo.advanceTerminal(expected,'signed.correct.successor',fact,2),
    repo.advanceTerminal(expected,'signed.alternate.successor',fact,2),
  ]);
  expect(pair.map(x=>x.status).sort()).toEqual(['advanced','conflict']);
  expect(current.revision).toBe(3);
  expect((current.terminal_at_bats as unknown[]).length).toBe(1);
  expect(current.status).toBe(n===1?'completed':'active');
  expect(current.completed_at===null).toBe(n!==1);
 });
});

describe('v2 immutable strike-cap row validation and actual terminal CAS (#529)',()=>{
 const k=(cap:number)=>({pitchNumber:1,initials:'P1',outcome:'K',
  hintsRevealed:0,wrongGuesses:cap,resolution:'strikeout'});
 it.each([1,2,3] as const)('decodes cap-%i K facts without changing default-three',cap=>{
  const saved={...row(),revision:cap,terminal_at_bats:[k(cap)]};
  expect(normalizeCustomNineAttemptFacts([k(cap)],2,cap)).toMatchObject([{wrongGuesses:cap}]);
  expect(decodeCustomLineupV2AttemptRow(saved,2,cap).terminalAtBats).toHaveLength(1);
  if(cap<3)expect(()=>decodeCustomLineupV2AttemptRow(saved,2)).toThrow();
  for(const other of [1,2,3].filter(n=>n!==cap)){
   expect(()=>normalizeCustomNineAttemptFacts([k(other)],2,cap)).toThrow();
  }
 });
 it.each([1,2] as const)('reads persisted cap-%i K from the real repository projection',async cap=>{
  const stored={...row(),revision:cap,terminal_at_bats:[k(cap)]};
  const maybeSingle=vi.fn().mockResolvedValue({data:stored,error:null});
  const eq=vi.fn().mockReturnThis();
  const select=vi.fn().mockReturnValue({eq,maybeSingle});
  const from=vi.fn().mockReturnValue({select});
  const repo=createSupabaseCustomLineupV2ReservationRepository(
   {from} as unknown as SupabaseClient,2,cap);
  const saved=await repo.getByKey(KEY);
  expect(saved?.terminalAtBats).toMatchObject([{
   pitchNumber:1,outcome:'K',resolution:'strikeout',wrongGuesses:cap,
  }]);
  expect(from).toHaveBeenCalledWith('custom_nine_attempt_states');
 });
 it('rejects malformed cap values and preserves old three-strike normalization',()=>{
  for(const bad of [0,4,-1,1.5,null,'2']){
   expect(()=>normalizeCustomNineAttemptFacts([],2,bad as 1|2|3)).toThrow();
  }
  expect(()=>normalizeCustomNineAttemptFacts([k(2)],9)).toThrow();
  expect(normalizeCustomNineAttemptFacts([k(3)],9)).toMatchObject([{wrongGuesses:3}]);
 });
 it.each([1,2,3] as const)('commits cap-%i terminal via real repository CAS once',async cap=>{
  let current={...row()} as Record<string,unknown>;
  const update=vi.fn((payload:Record<string,unknown>)=>{
   const predicates:Record<string,unknown>={};
   const builder={eq:(key:string,value:unknown)=>{predicates[key]=value;return builder;},
    select:()=>({maybeSingle:async()=>{
     if(!Object.entries(predicates).every(([key,value])=>current[key]===value))
      return {data:null,error:null};
     current={...current,...payload};return {data:{...current},error:null};
    }})};
   return builder;
  });
  const repo=createSupabaseCustomLineupV2ReservationRepository(
   {from:()=>({update})} as unknown as SupabaseClient,2,cap);
  const before=decodeCustomLineupV2AttemptRow(row(),2,cap);
  const fact={pitchNumber:1,initials:'P1',outcome:'K' as const,
   hintsRevealed:0 as const,wrongGuesses:cap,resolution:'strikeout' as const};
  const results=await Promise.all([
   repo.advanceTerminal(before,'signed.next',fact),
   repo.advanceTerminal(before,'signed.other',fact),
  ]);
  expect(results.map(x=>x.status).sort()).toEqual(['advanced','conflict']);
  expect(current.terminal_at_bats).toMatchObject([{wrongGuesses:cap,outcome:'K'}]);
  expect(update).toHaveBeenCalledTimes(2);
 });
 it.each([1,2] as const)('blocks cap-%i K if v2 repo still configured as default three',async cap=>{
  const update=vi.fn();
  const repo=createSupabaseCustomLineupV2ReservationRepository(
   {from:()=>({update})} as unknown as SupabaseClient,2);
  await expect(repo.advanceTerminal(decodeCustomLineupV2AttemptRow(row(),2),
   'signed.next',{pitchNumber:1,initials:'P1',outcome:'K',hintsRevealed:0,
   wrongGuesses:cap,resolution:'strikeout'})).rejects.toMatchObject({kind:'invalid-row'});
  expect(update).not.toHaveBeenCalled();
 });
});

describe('prospective private Custom result account provenance',()=>{
 const A='123e4567-e89b-42d3-a456-426614174099';
 const B='123e4567-e89b-42d3-a456-426614174098';
 const fact={pitchNumber:1,initials:'P1',outcome:'HR' as const,
  hintsRevealed:0 as const,wrongGuesses:0 as const,resolution:'correct' as const};
 const guestFields={result_account_bound:false,result_account_id:null,result_account_verified_revision:null};
 function storedDb(initial:Record<string,unknown>){
  let current={...initial};
  const update=vi.fn((payload:Record<string,unknown>)=>{
   const predicates:Record<string,unknown>={};
   const builder={eq:(key:string,value:unknown)=>{predicates[key]=value;return builder;},
    select:()=>({maybeSingle:async()=>{
     if(!Object.entries(predicates).every(([key,value])=>current[key]===value))
       return {data:null,error:null};
     current={...current,...payload};return {data:{...current},error:null};
    }})};return builder;
  });
  const from=vi.fn(()=>({update,select:()=>{
   const predicates:Record<string,unknown>={};
   const builder={eq:(key:string,value:unknown)=>{predicates[key]=value;return builder;},
    maybeSingle:async()=>({data:Object.entries(predicates).every(([key,value])=>current[key]===value)
      ?{...current}:null,error:null})};return builder;
  }}));
  return {client:{from} as unknown as SupabaseClient,update,read:()=>current};
 }
 it('captures verified owner at reservation and refuses another account or guest continuation',async()=>{
  const db=fakeDb();
  const repo=createSupabaseCustomLineupV2ReservationRepository(db.client,1,3,A);
  const created=await repo.getOrCreate(KEY,TOKEN);
  expect(created.state.resultAccount).toEqual({bound:true,id:A,verifiedRevision:0});
  expect((await repo.getByKey(KEY))?.resultAccount).toEqual(created.state.resultAccount);
  for(const scope of [B,null]){
   const other=createSupabaseCustomLineupV2ReservationRepository(db.client,1,3,scope);
   expect(await other.getByKey(KEY)).toBeNull();
   await expect(other.getOrCreate(KEY,TOKEN)).rejects.toMatchObject({kind:'query'});
  }
  expect(db.map.size).toBe(1);
 });
 it('binds only the winning active CAS, with no later cross-account reassignment',async()=>{
  const initial={...row(),...guestFields};
  const db=storedDb(initial);
  const ra=createSupabaseCustomLineupV2ReservationRepository(db.client,1,3,A);
  const rb=createSupabaseCustomLineupV2ReservationRepository(db.client,1,3,B);
  const beforeA=(await ra.getByKey(KEY))!,beforeB=(await rb.getByKey(KEY))!;
  const results=await Promise.all([
   ra.advanceHint(beforeA,'signed.next.a'),
   rb.advanceHint(beforeB,'signed.next.b'),
  ]);
  expect(results.map(v=>v.status).sort()).toEqual(['advanced','conflict']);
  const owner=db.read().result_account_id;
  expect([A,B]).toContain(owner);
  const winner=owner===A?ra:rb, loser=owner===A?rb:ra;
  expect(await loser.getByKey(KEY)).toBeNull();
  const saved=(await winner.getByKey(KEY))!;
  expect(saved.resultAccount).toEqual({bound:true,id:owner,verifiedRevision:1});
  expect(await loser.advanceTerminal(saved,'signed.final.loser',fact)).toEqual({status:'conflict'});
  const final=await winner.advanceTerminal(saved,'signed.final.owner',fact);
  expect(final).toMatchObject({status:'advanced',state:{status:'completed',
    resultAccount:{bound:true,id:owner,verifiedRevision:2}}});
  expect(await loser.getByKey(KEY)).toBeNull();
  await expect(loser.advanceTerminal(saved,'signed.final.retry',fact)).resolves.toEqual({status:'conflict'});
  expect(db.read().result_account_id).toBe(owner);
 });
 it('preserves anonymous completions and denies all reads of deleted/invalidated account tombstones',async()=>{
  const guest=storedDb({...row(),...guestFields});
  const repo=createSupabaseCustomLineupV2ReservationRepository(guest.client,1,3,null);
  const saved=(await repo.getByKey(KEY))!;
  const final=await repo.advanceTerminal(saved,'signed.final',fact);
  expect(final).toMatchObject({status:'advanced',state:{status:'completed',
    resultAccount:{bound:false,id:null,verifiedRevision:null}}});
  const later=createSupabaseCustomLineupV2ReservationRepository(guest.client,1,3,B);
  const completed=(await later.getByKey(KEY))!;
  expect(completed.resultAccount).toEqual({bound:false,id:null,verifiedRevision:null});
  await expect(later.advanceTerminal(completed,'signed.replay',fact)).rejects.toMatchObject({kind:'invalid-row'});
  const tombstone=storedDb({...row(),...guestFields,result_account_bound:true});
  for(const scope of [A,B,null]){
    const foreign=createSupabaseCustomLineupV2ReservationRepository(tombstone.client,1,3,scope);
    expect(await foreign.getByKey(KEY)).toBeNull();
  }
 });
 it('fails closed if enabled reads omit provenance or the verified revision is inconsistent',async()=>{
  const db=storedDb(row());
  await expect(createSupabaseCustomLineupV2ReservationRepository(db.client,1,3,A).getByKey(KEY))
    .rejects.toMatchObject({kind:'invalid-row'});
  expect(()=>decodeCustomLineupV2AttemptRow({...row(),result_account_bound:true,
    result_account_id:A,result_account_verified_revision:1},1)).toThrow();
  expect(()=>decodeCustomLineupV2AttemptRow({...row(),result_account_bound:false,
    result_account_id:A,result_account_verified_revision:0},1)).toThrow();
 });
});
