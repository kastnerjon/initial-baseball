import { NextRequest } from 'next/server';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import {createHash} from 'node:crypto';
import { GET, POST } from './route';
import { managementContext } from '../../../serverCreatorLineupManagement';

const {verify,rpc,from}=vi.hoisted(()=>({verify:vi.fn(),rpc:vi.fn(),from:vi.fn()}));
vi.mock('server-only',()=>({}));
vi.mock('../../../serverCreatorAccountAuth',async original=>({
  ...await original<typeof import('../../../serverCreatorAccountAuth')>(),
  creatorAuthClient:()=>({client:{},finish:(r:Response)=>r}),inspectCreatorAccountSession:verify,
}));
vi.mock('../../../serverSupabaseClient',()=>({createServerSupabaseClient:()=>({from,rpc:(...args:unknown[])=>{
  const reply=rpc(...args);
  return Object.assign(reply,{abortSignal:()=>reply});
}})}));
vi.mock('../../../canonicalDailyPlayerLookup',()=>({getCanonicalDailyPlayer:(id:string)=>({displayName:id==='secret-A'?'Alpha':'Beta'})}));
const id='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const owner='123e4567-e89b-42d3-a456-426614174099';
const origin='https://example.test';
const url=origin+'/api/account/creator-report';
const headers={origin,'x-creator-lineup':id,'x-creator-action':'delete','x-creator-management':managementContext(owner,id)};
const send=(change:Record<string,string>={},body?:string,to=url)=>
  POST(new NextRequest(to,{method:'POST',headers:{...headers,...change},...(body===undefined?{}:{body})}));
const read=(context=owner,puzzle=id)=>GET(new NextRequest(url,{headers:{'x-creator-lineup':puzzle,'x-creator-context':context}}));
const write=vi.fn(),select=vi.fn(),done=vi.fn();
beforeEach(()=>{
  vi.resetAllMocks();
  vi.stubEnv('COMMUNITY_LINEUPS_ENABLED','false');
  for(const key of ['CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED','CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED',
    'CUSTOM_LINEUP_RETIREMENT_READ_ENABLED','CUSTOM_LINEUP_RETIREMENT_WRITE_ENABLED','CREATOR_AUTH_ENABLED'])vi.stubEnv(key,'true');
  vi.stubEnv('CREATOR_AUTH_SITE_URL',origin);
  vi.stubEnv('SUPABASE_URL','https://local.invalid');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY','synthetic');
  verify.mockResolvedValue({kind:'verified',id:owner});
  rpc.mockResolvedValue({data:{username:null,title:'Team',issuedAt:'2026-12-23',average:null,total:0,players:[{id:'fixture',average:null}],leaders:[]}});
  from.mockReturnValue({upsert:write});write.mockReturnValue({select});select.mockReturnValue({abortSignal:done});
  done.mockResolvedValue({data:[{puzzle_id:id}],error:null});
});
afterEach(()=>{vi.unstubAllEnvs();});

const metadata={puzzle_id:id,display_title:'Team',issued_at:'2026-12-23T12:00:00Z',private:owner};
function query(data:unknown){
  const chain={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),in:vi.fn().mockReturnThis(),
    abortSignal:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue({data})};
  from.mockReturnValueOnce(chain);
  return chain;
}
it('reports visibility only on the verified page and withholds management on statistics timeout',async()=>{
  for(const key of ['COMMUNITY_LINEUPS_ENABLED','ACCOUNT_PROFILE_ENABLED','CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED'])vi.stubEnv(key,'true');
  expect(await (await read()).json()).not.toHaveProperty('listed');
  expect(from).not.toHaveBeenCalled();
  query(null).abortSignal.mockResolvedValue({data:[{puzzle_id:id}],count:1});
  expect(await (await read('page')).json()).toMatchObject({listed:true,total:0});
  rpc.mockResolvedValueOnce({data:null,error:{code:'57014'},status:500});
  const owned=query(metadata);
  query(null).abortSignal.mockResolvedValue({data:[],count:0});
  const result=await read('page');
  expect(result.headers.has('x-creator-management')).toBe(false);
  expect(result.headers.get('cache-control')).toBe('private, no-store');
  expect(await result.json()).toEqual({kind:'summary',title:'Team',issuedAt:metadata.issued_at,listed:false});
  expect(from.mock.calls).toEqual([['community_current'],['custom_lineup_creations_v1'],['community_current']]);
  expect(owned.select).toHaveBeenCalledWith('puzzle_id,display_title,issued_at');
  expect(owned.eq.mock.calls).toEqual([['creator_account_id',owner],['schema_version',2],['puzzle_id',id]]);
  expect(write).not.toHaveBeenCalled();
});
it('requires an independent owner check when the report never settles',async()=>{
  vi.useFakeTimers();
  try{
    rpc.mockReturnValueOnce(new Promise(()=>{}));
    query(metadata);
    const pending=read('page');
    await vi.advanceTimersByTimeAsync(5001);
    expect(await (await pending).json()).toEqual({kind:'summary',title:'Team',issuedAt:metadata.issued_at});
    expect(from.mock.calls).toEqual([['custom_lineup_creations_v1']]);
  }finally{vi.useRealTimers();}
});
it('never recovers a denied, invalid, missing, or non-page report',async()=>{
  rpc.mockResolvedValueOnce({data:null,error:{code:'42501'},status:403}).mockResolvedValueOnce({data:{}})
    .mockResolvedValueOnce({data:null}).mockResolvedValueOnce({data:null,error:{code:''},status:503});
  for(const status of [503,503,404])expect((await read('page')).status).toBe(status);
  expect((await read()).status).toBe(503);
  expect(from).not.toHaveBeenCalled();
});
it('rechecks the exact active issuer after transport loss and never bypasses retirement',async()=>{
  rpc.mockResolvedValue({data:null,error:{code:''},status:0});
  query(null);
  expect((await read('page')).status).toBe(404);
  query({...metadata,puzzle_id:id.slice(0,-1)+'1'});
  expect((await read('page')).status).toBe(503);
  expect(from.mock.calls).toEqual([['custom_lineup_creations_v1'],['custom_lineup_creations_v1']]);
  vi.stubEnv('CUSTOM_LINEUP_RETIREMENT_READ_ENABLED','false');
  const owned=query(metadata);
  expect(await (await read('page')).json()).toEqual({kind:'summary',title:'Team',issuedAt:metadata.issued_at});
  expect(from).toHaveBeenLastCalledWith('custom_nine_issued_challenges');
  expect(owned.eq).toHaveBeenCalledWith('ruleset_version','points-v4');
});

it('rejects missing session, owner changes, malformed ID and disabled reads before privileged access',async()=>{
  verify.mockResolvedValueOnce({kind:'guest'});
  expect((await read()).status).toBe(401);
  expect((await read('different')).status).toBe(409);
  expect((await read(owner,'invalid')).status).toBe(404);
  vi.stubEnv('CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED','false');
  expect((await read()).status).toBe(404);
  expect(rpc).not.toHaveBeenCalled();
});
it('binds owner from session, retains ties and hides private fields',async()=>{
  const leaders=[{rank:1,name:null,points:4},{rank:1,name:'Ace',points:4}];
  rpc.mockResolvedValue({data:{title:'Team',issuedAt:'2026-12-23',average:4,total:2,username:'Yoni',players:[{id:'secret-B',average:3.5},{id:'secret-A',average:0.5}],leaders,private:'secret'}});
  const result=await read(createHash('sha256').update('initial-baseball:my-creations:v1:'+owner).digest('hex'));
  expect(rpc).toHaveBeenCalledWith('custom_creator_report_v1',{p_puzzle_id:id,p_owner:owner});
  expect(result.headers.get('cache-control')).toContain('no-store');
  expect(await result.json()).toEqual({title:'Team',issuedAt:'2026-12-23',average:4,total:2,username:'Yoni',players:[{name:'Beta',average:3.5},{name:'Alpha',average:0.5}],leaders});
});
it('fails closed on a foreign lineup and invalid aggregates',async()=>{
  rpc.mockResolvedValueOnce({data:null}).mockResolvedValueOnce({data:{username:null,title:'Team',issuedAt:'2026-12-23',average:null,total:0,players:[{id:'secret-A',average:1}],leaders:[]}});
  expect((await read()).status).toBe(404);
  const result=await read();
  expect(result.status).toBe(503);
  expect(await result.text()).not.toContain('secret');
});
it('supports verified preview owners when account results are disabled',async()=>{
  vi.stubEnv('ACCOUNT_GAME_RESULTS_ENABLED','false');
  rpc.mockResolvedValue({data:{username:null,title:'Team',issuedAt:'2026-12-23',average:null,total:0,players:[{id:'secret-A',average:null}],leaders:[]}});
  expect((await read('session')).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith('custom_creator_report_v1',{p_puzzle_id:id,p_owner:owner});
  vi.stubEnv('ACCOUNT_GAME_RESULTS_ENABLED','true');
  expect((await read('session')).status).toBe(409);
  expect(rpc).toHaveBeenCalledTimes(1);
});

it('treats a verification outage as retryable on both methods, without calling the service',async()=>{
  verify.mockResolvedValue({kind:'unavailable'});
  for(const response of [await read('page'),await send()]){
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.has('x-creator-management')).toBe(false);
  }
  expect(rpc).not.toHaveBeenCalled();
  expect(from).not.toHaveBeenCalled();
});

it('only offers management on a verified private report and requires both exact switches',async()=>{
  expect((await read('page')).headers.get('x-creator-management')).toBe(headers['x-creator-management']);
  expect((await read(owner)).headers.has('x-creator-management')).toBe(false);
  rpc.mockResolvedValueOnce({data:null});
  expect((await read('page')).headers.has('x-creator-management')).toBe(false);
  for(const key of ['CUSTOM_LINEUP_RETIREMENT_WRITE_ENABLED','CUSTOM_LINEUP_RETIREMENT_READ_ENABLED',
    'CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED','CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED','CREATOR_AUTH_ENABLED']){
    vi.stubEnv(key,'TRUE');
    expect((await read('page')).headers.has('x-creator-management')).toBe(false);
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
  verify.mockResolvedValueOnce({kind:'guest'}).mockResolvedValueOnce({kind:'verified',id:owner.slice(0,-1)+'8'});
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
