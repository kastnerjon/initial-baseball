import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
vi.mock('server-only', () => ({}));
const mocks = vi.hoisted(() => ({auth:vi.fn(),status:vi.fn(),resume:vi.fn(),terminal:vi.fn(),runtime:vi.fn(),submit:vi.fn(),db:vi.fn()}));
vi.mock('../../../serverCreatorAccountAuth', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../serverCreatorAccountAuth')>();
  return {...actual,creatorAuthClient:()=>({client:{},finish:(r:Response)=>r}),inspectCreatorAccountSession:mocks.auth};
});
vi.mock('../../../serverSupabaseClient',()=>({createServerSupabaseClient:mocks.db}));
vi.mock('../../../serverCanonicalRuntime',()=>({createServerPrimarySignedRuntime:mocks.runtime}));
vi.mock('../../../supabasePrimaryDailyAccountCheckpointStore',()=>({createSupabasePrimaryDailyAccountCheckpointStore:()=>({})}));
vi.mock('../../../primaryDailyAccountCheckpointService',async importOriginal=>{
  const actual=await importOriginal<typeof import('../../../primaryDailyAccountCheckpointService')>();
  return {...actual,createPrimaryDailyAccountCheckpointService:()=>({status:mocks.status,resume:mocks.resume,readTerminalForCompletion:mocks.terminal})};
});
vi.mock('../../../primaryDailyCompletionService',()=>({createPrimaryDailyCompletionService:()=>({submit:mocks.submit})}));
vi.mock('../../../supabasePrimaryDailyCompletionStore',()=>({createSupabasePrimaryDailyCompletionStore:()=>({})}));
import { POST } from './route';
import { createPrimaryGameRequestCredentials } from '../../../primaryGameRequestCredentials';
const origin='https://game.example',owner='123e4567-e89b-42d3-a456-426614174099',other='123e4567-e89b-42d3-a456-426614174098';
const lineupId='daily-2026-12-23-editorial-abcdef01',secret='test-secret-for-account-resume-1234567890';
const attemptId='907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
function req(body:unknown={lineupId},expected=owner,cookie='sb-qa-auth-token=value',source=origin) {
  return new NextRequest(origin+'/api/daily/account-resume',{method:'POST',headers:{origin:source,cookie,
    'content-type':'application/json','x-expected-account-id':expected},body:JSON.stringify(body)});
}
beforeEach(()=>{
  vi.clearAllMocks();
  vi.stubEnv('PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED','true');
  vi.stubEnv('ACCOUNT_GAME_RESULTS_ENABLED','true');vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM','2026-12-23');
  vi.stubEnv('CREATOR_AUTH_ENABLED','true');vi.stubEnv('CREATOR_AUTH_SITE_URL',origin);
  vi.stubEnv('SUPABASE_URL','https://qa.supabase.co');vi.stubEnv('SUPABASE_PUBLISHABLE_KEY','sb_publishable_test');
  vi.stubEnv('DAILY_PROGRESSION_SECRET',secret);
  mocks.auth.mockResolvedValue({kind:'verified',id:owner});
  mocks.status.mockResolvedValue({kind:'active',attemptId,revision:2});
  mocks.resume.mockResolvedValue({kind:'active',attemptId,revision:2,progressionToken:'resume-token',
    completedAtBats:[],strikeCount:1,resolvedNames:[],hintBundle:{}});
  mocks.terminal.mockResolvedValue({progressionToken:'private-terminal-token',browserDigest:'c'.repeat(64),attemptId,revision:9});
  mocks.runtime.mockResolvedValue({});
  mocks.submit.mockResolvedValue({status:'created'});
});
afterEach(()=>vi.unstubAllEnvs());
describe('verified Primary account resume HTTP boundary',()=>{
  it('requires the configured flag, same origin, exact primary ID and freshly verified expected account',async()=>{
    vi.stubEnv('PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED','false');
    expect((await POST(req())).status).toBe(404);
    vi.stubEnv('PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED','true');
    expect((await POST(req({lineupId,accountId:other}))).status).toBe(400);
    expect((await POST(req({lineupId},owner,'sb-qa-auth-token=value','https://foreign.example'))).status).toBe(403);
    expect((await POST(req({lineupId:'daily-2026-12-22-editorial-abcdef01'}))).status).toBe(404);
    expect((await POST(req({lineupId},owner,''))).status).toBe(401);
    expect((await POST(req({lineupId},other))).status).toBe(409);
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it('issues only the current browser credential and resumes the exact verified account scope',async()=>{
    const response=await POST(req());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const cookie=response.headers.get('set-cookie')!.match(/ib-primary-game-browser-v1=[^;,]+/)![0];
    const browser=createPrimaryGameRequestCredentials(secret).browser(cookie,origin,false);
    expect(mocks.resume).toHaveBeenCalledWith({verifiedAccountId:owner,puzzleId:lineupId,purpose:'ranked'},browser.browserDigest,{});
    const result=await response.json();
    expect(result).toMatchObject({kind:'active',lineupId,attemptId,revision:2});
    expect(JSON.stringify(result)).not.toContain(browser.browserDigest);
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it('recovers a committed terminal checkpoint server-side without returning its proof or browser digest',async()=>{
    mocks.status.mockResolvedValue({kind:'terminal',attemptId,revision:9});
    const response=await POST(req());
    expect(await response.json()).toEqual({kind:'completed',lineupId});
    expect(mocks.runtime).toHaveBeenCalledWith(lineupId,'2026-12-23','c'.repeat(64),owner);
    expect(mocks.submit).toHaveBeenCalledWith('private-terminal-token',owner);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
  it('fails closed on lost/rejected recovery rather than creating an empty game',async()=>{
    mocks.status.mockResolvedValue({kind:'terminal',attemptId,revision:9});
    mocks.submit.mockRejectedValue(new Error('receipt unavailable'));
    expect((await POST(req())).status).toBe(503);
  });
});

it('retains active resume and terminal recovery when new account admissions are paused',async()=>{
  vi.stubEnv('ACCOUNT_ACTIVE_GAME_ADMISSIONS_PAUSED','true');
  expect((await POST(req())).status).toBe(200);
  expect(mocks.resume).toHaveBeenCalledTimes(1);
  mocks.status.mockResolvedValue({kind:'terminal',attemptId,revision:9});
  expect(await (await POST(req())).json()).toEqual({kind:'completed',lineupId});
  expect(mocks.submit).toHaveBeenCalledWith('private-terminal-token',owner);
});

it('returns only expired status without a proof, credentials, or completion attempt',async()=>{
  mocks.status.mockResolvedValue({kind:'expired',attemptId,revision:2});
  const response=await POST(req());
  expect(await response.json()).toEqual({kind:'expired',lineupId});
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(mocks.resume).not.toHaveBeenCalled();expect(mocks.submit).not.toHaveBeenCalled();
});
