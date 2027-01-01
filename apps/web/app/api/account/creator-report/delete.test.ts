import { NextRequest } from 'next/server';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { GET, POST } from './route';
import { managementContext } from '../../../serverCreatorLineupManagement';

const {verify,rpc,from}=vi.hoisted(()=>({verify:vi.fn(),rpc:vi.fn(),from:vi.fn()}));
vi.mock('server-only',()=>({}));
vi.mock('../../../serverCreatorAccountAuth',async original=>({
  ...await original<typeof import('../../../serverCreatorAccountAuth')>(),
  creatorAuthClient:()=>({client:{},finish:(r:Response)=>r}),verifiedCreatorAccount:verify,
}));
vi.mock('../../../serverSupabaseClient',()=>({createServerSupabaseClient:()=>({from,rpc})}));
vi.mock('../../../canonicalDailyPlayerLookup',()=>({getCanonicalDailyPlayer:()=>({displayName:'Alpha'})}));
const id='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const owner='123e4567-e89b-42d3-a456-426614174099';
const origin='https://example.test';
const url=origin+'/api/account/creator-report';
const headers={origin,'x-creator-lineup':id,'x-creator-action':'delete','x-creator-management':managementContext(owner,id)};
const send=(change:Record<string,string>={},body?:string,to=url)=>
  POST(new NextRequest(to,{method:'POST',headers:{...headers,...change},...(body===undefined?{}:{body})}));
const read=(context='page')=>GET(new NextRequest(url,{headers:{'x-creator-lineup':id,'x-creator-context':context}}));
const write=vi.fn(),select=vi.fn(),done=vi.fn();
beforeEach(()=>{
  vi.resetAllMocks();
  for(const key of ['CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED','CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED',
    'CUSTOM_LINEUP_RETIREMENT_READ_ENABLED','CUSTOM_LINEUP_RETIREMENT_WRITE_ENABLED','CREATOR_AUTH_ENABLED'])vi.stubEnv(key,'true');
  vi.stubEnv('CREATOR_AUTH_SITE_URL',origin);
  vi.stubEnv('SUPABASE_URL','https://local.invalid');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY','synthetic');
  verify.mockResolvedValue({id:owner});
  rpc.mockResolvedValue({data:{username:null,title:'Team',issuedAt:'2026-12-23',average:null,total:0,players:[{id:'fixture',average:null}],leaders:[]}});
  from.mockReturnValue({upsert:write});write.mockReturnValue({select});select.mockReturnValue({abortSignal:done});
  done.mockResolvedValue({data:[{puzzle_id:id}],error:null});
});
afterEach(()=>{vi.unstubAllEnvs();});

it('only offers management on a verified private report and requires both exact switches',async()=>{
  expect((await read()).headers.get('x-creator-management')).toBe(headers['x-creator-management']);
  expect((await read(owner)).headers.has('x-creator-management')).toBe(false);
  rpc.mockResolvedValueOnce({data:null});
  expect((await read()).headers.has('x-creator-management')).toBe(false);
  for(const key of ['CUSTOM_LINEUP_RETIREMENT_WRITE_ENABLED','CUSTOM_LINEUP_RETIREMENT_READ_ENABLED']){
    vi.stubEnv(key,'TRUE');
    expect((await read()).headers.has('x-creator-management')).toBe(false);
    expect((await send()).status).toBe(404);
    vi.stubEnv(key,'true');
  }
  expect(from).not.toHaveBeenCalled();
});
it('rejects foreign requests, action confusion, body selectors and changed accounts before writes',async()=>{
  for(const patch of [{origin:''},{origin:'https://wrong.test'},{'sec-fetch-site':'cross-site'}] as Record<string,string>[]){
    expect((await send(patch)).status).toBe(403);
  }
  expect((await send({},undefined,url+'?delete=1')).status).toBe(403);
  expect((await send({},undefined,'https://foreign.test/api/account/creator-report')).status).toBe(404);
  expect((await send({'x-creator-lineup':'bad'})).status).toBe(404);
  expect((await send({'x-creator-action':'unlist'})).status).toBe(400);
  expect((await send({},'{}')).status).toBe(400);
  expect((await send({'x-creator-management':'page'})).status).toBe(400);
  expect((await send({'x-creator-lineup':id.slice(0,-1)+'1'})).status).toBe(409);
  verify.mockResolvedValueOnce(null).mockResolvedValueOnce({id:owner.slice(0,-1)+'8'});
  expect((await send()).status).toBe(401);
  expect((await send()).status).toBe(409);
  expect(from).not.toHaveBeenCalled();
});
it('uses verified ownership and conflict-safe retries, with no privileged data in acknowledgements',async()=>{
  done.mockResolvedValueOnce({data:[{puzzle_id:id}],error:null}).mockResolvedValueOnce({data:[],error:null});
  for(let i=0;i<2;i++){
    const response=await send();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({deleted:true});
  }
  expect(from).toHaveBeenCalledWith('custom_lineup_retirements');
  expect(write).toHaveBeenCalledTimes(2);
  expect(write).toHaveBeenCalledWith({puzzle_id:id,owner_id:owner},{onConflict:'puzzle_id',ignoreDuplicates:true});
  expect(select).toHaveBeenCalledWith('puzzle_id');
});
it('does not confuse a lost acknowledgement, wrong issuer or unexpected receipt with success',async()=>{
  done.mockResolvedValueOnce({error:{code:'PT404',message:owner}}).mockRejectedValueOnce(new Error(owner))
    .mockResolvedValueOnce({error:{code:'40001'}}).mockResolvedValueOnce({data:[{puzzle_id:'other'}]});
  for(const status of [404,503,503,503]){
    const response=await send();
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({error:'unavailable'});
  }
});
