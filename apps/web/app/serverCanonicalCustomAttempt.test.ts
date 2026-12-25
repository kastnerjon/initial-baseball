import { describe,it,expect,vi } from 'vitest';
vi.mock('server-only',()=>({}));
import type { SupabaseClient } from '@supabase/supabase-js';
import { readCanonicalCustomAttempt,selectCanonicalCustomAttempt,inspectCustomAttemptAccess,canonicalCustomAttemptsEnabled } from './serverCanonicalCustomAttempt';
const account='123e4567-e89b-42d3-a456-426614174099', other='123e4567-e89b-42d3-a456-426614174098';
const id='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000',attempt='123e4567-e89b-42d3-a456-426614174010';
const digest='a'.repeat(64),secret='canonical-custom-test-secret-1234567890';
const row={attempt_id:attempt,browser_key_digest:digest,result_account_bound:true,result_account_id:account,
  result_account_verified_revision:3,revision:3,creator_seen:false};
function setup(data:unknown=row) {
  const query={select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data,error:null})};
  query.select.mockReturnValue(query);query.eq.mockReturnValue(query);
  const from=vi.fn().mockReturnValue(query),rpc=vi.fn().mockResolvedValue({data:{status:'ready',attempt_id:attempt,browser_key_digest:digest},error:null});
  return {query,from,rpc,db:{from,rpc} as unknown as SupabaseClient};
}
describe('private canonical Custom scope',()=>{
  it('reads exact verified owner and challenge without any browser credential',async()=>{
    const {db,query}=setup();
    const access=await readCanonicalCustomAttempt(account,id,null,db);
    expect(access).toEqual({kind:'account',accountId:account,challengeId:id,attemptId:attempt,browserKeyDigest:digest,cookieHeader:null,revision:3});
    expect(query.eq.mock.calls).toEqual([['challenge_id',id],['result_account_id',account],['canonical_account_attempt',true]]);
    expect(inspectCustomAttemptAccess(secret,access!,id,account).browser).toEqual({kind:'valid',browserKeyDigest:digest});
    expect(inspectCustomAttemptAccess(secret,access!,id,other).browser).toEqual({kind:'invalid'});
    expect(inspectCustomAttemptAccess(secret,access!,id,null).browser).toEqual({kind:'invalid'});
    expect(inspectCustomAttemptAccess(secret,access!,id,undefined).browser).toEqual({kind:'invalid'});
  });
  it('rejects corrupt/foreign rows and does not treat errors as an empty game',async()=>{
    for(const bad of [{...row,result_account_id:other},{...row,creator_seen:true},{...row,result_account_verified_revision:2}]){
      await expect(readCanonicalCustomAttempt(account,id,null,setup(bad).db)).rejects.toThrow();
    }
    expect(await readCanonicalCustomAttempt(account,id,null,setup(null).db)).toBeNull();
    const {db,query}=setup();query.maybeSingle.mockResolvedValue({data:null,error:{message:'unavailable'}});
    await expect(readCanonicalCustomAttempt(account,id,null,db)).rejects.toThrow();
  });
  it('selects through one RPC; ambiguity never becomes a new reservation',async()=>{
    const {db,rpc}=setup();
    expect(await selectCanonicalCustomAttempt(account,id,'signed-opening',null,db)).toMatchObject({kind:'ready',access:{attemptId:attempt,browserKeyDigest:digest}});
    expect(rpc).toHaveBeenCalledWith('select_custom_lineup_account_attempt',{p_account_id:account,p_challenge_id:id,
      p_initial_token:'signed-opening',p_new_digest:expect.stringMatching(/^[a-f0-9]{64}$/)});
    rpc.mockResolvedValue({data:{status:'ambiguous'},error:null});
    expect(await selectCanonicalCustomAttempt(account,id,'signed-opening',null,db)).toEqual({kind:'ambiguous'});
    expect(canonicalCustomAttemptsEnabled({CUSTOM_CANONICAL_ACCOUNT_ATTEMPTS_ENABLED:'true',ACCOUNT_GAME_RESULTS_ENABLED:'true'})).toBe(false);
  });
});
