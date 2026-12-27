import {NextRequest} from 'next/server';
import {expect,it,vi,afterEach} from 'vitest';
import {POST} from './route';
vi.mock('server-only',()=>({}));
const db=vi.hoisted(()=>({from:vi.fn()}));
vi.mock('../../../serverSupabaseClient',()=>({createServerSupabaseClient:()=>db}));
const id='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174099';
const origin='https://game.test';
function request(data:unknown,site=origin){
  return new NextRequest(origin+'/api/custom-lineup/creators',{method:'POST',body:JSON.stringify(data),
    headers:{'content-type':'application/json',origin:site}});
}
function enable(){
  for(const key of ['CUSTOM_LINEUP_CREATOR_ATTRIBUTION_ENABLED','CREATOR_AUTH_ENABLED','CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED'])vi.stubEnv(key,'true');
}
afterEach(()=>{vi.unstubAllEnvs();db.from.mockReset();});
it('requires rollout and exact link IDs with bounded same-origin input',async()=>{
  vi.stubEnv('CUSTOM_LINEUP_CREATOR_ATTRIBUTION_ENABLED','false');
  expect((await POST(request([id]))).status).toBe(404);
  enable();
  expect((await POST(request([id],'https://elsewhere.test'))).status).toBe(403);
  for(const invalid of [['*'],[],Array(51).fill(id),[id+'a'],{account:id},['a'.repeat(4096)]])
    expect((await POST(request(invalid))).status).toBe(400);
  expect(db.from).not.toHaveBeenCalled();
});
function rows(data:unknown[]){
  return {select(){return this;},in(){return this;},eq(){return this;},abortSignal(){return {data,error:null};}};
}
it('only projects a matching published name, no owner IDs or stale credit',async()=>{
  enable();
  const second=id.slice(0,-1)+'8';
  const row={puzzle_id:id,creator_account_id:'internal'};
  db.from.mockReturnValueOnce(rows([row,{...row,puzzle_id:second}])).mockReturnValueOnce(rows([
    {...row,display_alias:'Casey'}, {...row,puzzle_id:second,creator_account_id:'old',display_alias:'Wrong'}]));
  const response=await POST(request([id,second]));
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.json()).toEqual({[id]:'Casey'});
});
