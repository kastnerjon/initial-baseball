import {NextRequest} from 'next/server';
import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {GET} from './route';
const {verify,rpc}=vi.hoisted(()=>({verify:vi.fn(),rpc:vi.fn()}));
vi.mock('server-only',()=>({}));
vi.mock('../../../serverCreatorAccountAuth',()=>({
  creatorAuthConfiguration:()=>({}),creatorAuthClient:()=>({client:{},finish:(r:Response)=>r}),
  creatorAuthResponse:(r:Response)=>{r.headers.set('cache-control','private, no-store');return r;},
  verifiedCreatorAccount:verify,
}));
vi.mock('../../../serverSupabaseClient',()=>({createServerSupabaseClient:()=>({rpc})}));
vi.mock('../../../canonicalDailyPlayerLookup',()=>({getCanonicalDailyPlayer:(id:string)=>({displayName:id==='secret-A'?'Alpha':'Beta'})}));
const id='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const owner='123e4567-e89b-42d3-a456-426614174099';
function read(scope=owner,puzzle=id){
  return GET(new NextRequest('https://example.test/api/account/creator-report',{headers:{'x-creator-context':scope,'x-creator-lineup':puzzle}}));
}
afterEach(()=>{vi.unstubAllEnvs();});
beforeEach(()=>{
  vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED','true');
  vi.stubEnv('CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED','true');
  rpc.mockReset();verify.mockReset().mockResolvedValue({id:owner});
});
it('rejects missing session, owner changes, malformed ID and disabled reads before privileged access',async()=>{
  verify.mockResolvedValueOnce(null);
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
