import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
vi.mock('server-only',()=>({}));
const m=vi.hoisted(()=>({auth:vi.fn(),lookup:vi.fn(),resolution:vi.fn(),selectCookie:vi.fn(),permits:vi.fn(),bootFactory:vi.fn(),boot:vi.fn(),
  resolve:vi.fn(),hint:vi.fn(),submit:vi.fn(),read:vi.fn(),readActive:vi.fn()}));
vi.mock('./serverCanonicalCustomAttempt',async original=>{
 const real=await original<typeof import('./serverCanonicalCustomAttempt')>();
 return {...real,readCanonicalCustomAttempt:m.lookup,readCanonicalCustomResolution:m.resolution};
});
vi.mock('./serverCustomScopedAttempt',async original=>{
 const real=await original<typeof import('./serverCustomScopedAttempt')>();
 return {...real,selectCustomAttemptCookie:m.selectCookie};
});
vi.mock('./serverCustomAttemptOwnerRead',()=>({permitsCustomAttemptRead:m.permits}));
vi.mock('./serverCustomLineupV2AccountCreatorExclusion',()=>({inspectCustomLineupV2AccountCreator:m.auth}));
vi.mock('./serverCustomLineupV2AttemptBootstrap',()=>({createServerCustomLineupV2AttemptBootstrap:m.bootFactory}));
vi.mock('./serverCustomLineupV2IncorrectGuesses',()=>({createServerCustomLineupV2IncorrectGuessService:()=>({attempt:m.resolve})}));
vi.mock('./serverCustomLineupV2AttemptHints',()=>({createServerCustomLineupV2AttemptHintService:()=>({reveal:m.hint})}));
vi.mock('./serverCustomLineupV2CompletedAdmission',()=>({createServerCustomLineupV2CompletedAdmissionService:()=>({admit:m.submit})}));
vi.mock('./serverCustomLineupV2CompetitiveRead',()=>({isCustomLineupV2CompetitiveReadEnabled:()=>true,
 createServerCustomLineupV2CompetitiveRead:()=>({read:m.read,readActive:m.readActive})}));
import { handleCustomLineupV2GameplayPost } from './serverCustomLineupV2GameplayHttp';
import { createCustomLineupV2BrowserTransport } from './customLineupV2BrowserTransport';
const account='123e4567-e89b-42d3-a456-426614174099',other='123e4567-e89b-42d3-a456-426614174098';
const id='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const canonical={kind:'account',accountId:account,challengeId:id,attemptId:'123e4567-e89b-42d3-a456-426614174010',
 browserKeyDigest:'a'.repeat(64),cookieHeader:null};
const opening={puzzleId:id,rulesetVersion:'points-v4',strikeLimit:3,atBats:[{pitchNumber:1,initials:'AB'}],
 progressionToken:'signed-start',hintBundle:{pitchNumber:1,revealedCount:0,hints:[],checkpoints:[]}};
const ready={kind:'ready',bootstrap:opening,setCookie:null,attemptProgress:{strikeCount:0,completedAtBats:[]}};
type Action='bootstrap'|'hint'|'resolve'|'submit'|'comparison';
function req(action:Action,body?:unknown,expected=account){
 return handleCustomLineupV2GameplayPost(new Request('https://game.example/api/custom-lineup/challenges/'+id+'/attempt/'+action,{
   method:'POST',headers:{origin:'https://game.example','x-expected-account-id':expected,
    ...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})}),
   {params:Promise.resolve({puzzleId:id})},action);
}
beforeEach(()=>{
 vi.clearAllMocks();
 for(const flag of ['CUSTOM_CANONICAL_ACCOUNT_ATTEMPTS_ENABLED','ACCOUNT_GAME_RESULTS_ENABLED','CUSTOM_RESULT_ACCOUNT_LINKS_ENABLED',
  'CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED'])vi.stubEnv(flag,'true');
 m.auth.mockResolvedValue({owner:false,accountId:account,finish:(r:Response)=>r});
 m.bootFactory.mockReturnValue({bootstrap:m.boot});m.boot.mockResolvedValue(ready);
 m.resolution.mockResolvedValue({access:canonical});m.lookup.mockResolvedValue(canonical);m.selectCookie.mockResolvedValue({kind:'invalid'});
 m.permits.mockResolvedValue(true);
 m.resolve.mockResolvedValue({kind:'incorrect',strikeCount:1,revision:1,progressionToken:'signed-next'});
 m.hint.mockResolvedValue({kind:'revealed',hint:{},revision:1,progressionToken:'signed-hint'});
 m.submit.mockResolvedValue({kind:'admitted',status:'existing',populationAdmitted:true});
 m.read.mockResolvedValue({kind:'ready',snapshot:{points:4}});
});
afterEach(()=>vi.unstubAllEnvs());
describe('verified canonical Custom HTTP',()=>{
 it('uses the verified account on bootstrap, requires no other-browser cookie, and never emits internal IDs',async()=>{
  const response=await req('bootstrap');
  expect(response.status).toBe(200);
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(m.bootFactory).toHaveBeenCalledWith({accountScope:account,canonicalAccountAttempt:true});
  expect(m.selectCookie).not.toHaveBeenCalled();
  const raw=JSON.stringify(await response.json());
  expect(raw).not.toContain(canonical.browserKeyDigest);expect(raw).not.toContain(canonical.attemptId);
 });
 it('routes guesses, hints, completion and comparison to the same private canonical attempt',async()=>{
  expect((await req('resolve',{progressionToken:'signed-start',giveUp:true})).status).toBe(200);
  expect(m.resolve).toHaveBeenCalledWith(id,canonical,{progressionToken:'signed-start',giveUp:true},false);
  expect((await req('hint',{progressionToken:'signed-start'})).status).toBe(200);
  expect(m.hint).toHaveBeenCalledWith(id,canonical,'signed-start');
  expect((await req('submit')).status).toBe(200);expect(m.submit).toHaveBeenCalledWith(id,canonical);
  expect((await req('comparison')).status).toBe(200);expect(m.read).toHaveBeenCalledWith(id,canonical);
  expect(m.resolution).toHaveBeenCalledOnce();expect(m.resolution).toHaveBeenCalledWith(account,id,null);
  expect(m.lookup).toHaveBeenCalledTimes(3);expect(m.selectCookie).not.toHaveBeenCalled();
 });
 it('rejects stale account headers before canonical lookup, and excludes verified creators',async()=>{
  expect((await req('resolve',{progressionToken:'signed-start',giveUp:true},other)).status).toBe(409);
  expect(m.lookup).not.toHaveBeenCalled();expect(m.resolution).not.toHaveBeenCalled();
  m.auth.mockResolvedValue({owner:true,accountId:account,finish:(r:Response)=>r});
  expect((await req('resolve',{progressionToken:'signed-start',giveUp:true})).status).toBe(403);
  expect(m.resolution).not.toHaveBeenCalled();expect(m.resolve).not.toHaveBeenCalled();
  expect((await req('submit')).status).toBe(403);expect(m.submit).not.toHaveBeenCalled();
 });
 it('only uses verified legacy access when the selected account has no canonical row',async()=>{
  m.resolution.mockResolvedValue(null);
  m.selectCookie.mockResolvedValue({kind:'ready',cookie:'verified-legacy',finish:(r:Response)=>r});
  m.permits.mockResolvedValueOnce(false);
  const input={progressionToken:'signed-start',giveUp:true};
  expect((await req('resolve',input)).status).toBe(403);
  expect(m.resolve).not.toHaveBeenCalled();
  expect((await req('resolve',input)).status).toBe(200);
  expect(m.permits).toHaveBeenCalledWith(id,'verified-legacy',account,true);
  expect(m.resolve).toHaveBeenCalledOnce();expect(m.resolve).toHaveBeenCalledWith(id,'verified-legacy',input,false);
 });
 it('preserves ambiguity rather than starting another game; an explicitly verified legacy credential may continue',async()=>{
  m.boot.mockResolvedValueOnce({kind:'ambiguous'});
  const response=await req('bootstrap');expect(response.status).toBe(409);
  expect(await response.json()).toEqual({error:'account_attempt_conflict'});
  m.boot.mockResolvedValueOnce({kind:'ambiguous'}).mockResolvedValueOnce(ready);
  m.selectCookie.mockResolvedValue({kind:'ready',cookie:'verified-legacy',finish:(r:Response)=>r});
  const restored=await req('bootstrap');expect(restored.status).toBe(200);
  expect(m.permits).toHaveBeenCalledWith(id,'verified-legacy',account,true);
  expect(m.bootFactory).toHaveBeenLastCalledWith({accountScope:account});
 });
 it('preserves the explicit ambiguity error in the browser transport',async()=>{
  const port=vi.fn(async()=>Response.json({error:'account_attempt_conflict'},{status:409}));
  const locks={request:async<T>(_name:string,_options:{mode:'exclusive'},task:()=>Promise<T>)=>task()};
  await expect(createCustomLineupV2BrowserTransport(port,locks,true,account).bootstrap(id))
   .rejects.toMatchObject({kind:'account_attempt_conflict'});
 });
});

it('keeps existing Custom actions available during pause and refuses a new uncredentialed start',async()=>{
  vi.stubEnv('ACCOUNT_ACTIVE_GAME_ADMISSIONS_PAUSED','true');
  m.boot.mockResolvedValueOnce({kind:'paused'});
  const blocked=await req('bootstrap');
  expect(blocked.status).toBe(503);
  expect(await blocked.json()).toEqual({error:'account_admissions_paused'});
  expect(m.bootFactory).toHaveBeenCalledWith({accountScope:account,canonicalAccountAttempt:true,canonicalAdmissionsPaused:true});
  expect((await req('resolve',{progressionToken:'signed-start',giveUp:true})).status).toBe(200);
  expect(m.resolve).toHaveBeenCalledWith(id,canonical,{progressionToken:'signed-start',giveUp:true},false);
  expect((await req('submit')).status).toBe(200);
  expect(m.submit).toHaveBeenCalledWith(id,canonical);
  m.boot.mockResolvedValueOnce({kind:'paused'}).mockResolvedValueOnce(ready);
  m.selectCookie.mockResolvedValue({kind:'ready',cookie:'verified-legacy',finish:(r:Response)=>r});
  expect((await req('bootstrap')).status).toBe(200);
  expect(m.permits).toHaveBeenCalledWith(id,'verified-legacy',account,true);
});
