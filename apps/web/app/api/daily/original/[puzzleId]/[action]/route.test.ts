import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';
import { createOriginalPrimaryAttemptBrowserCredential } from '../../../../../customNineAttemptBrowserCredential';
vi.mock('server-only', () => ({}));

const mocks = vi.hoisted(() => ({
  game: vi.fn(), config: vi.fn(), auth: vi.fn(), session: vi.fn(),
  readScorecard: vi.fn(), getBootstrap: vi.fn(), resolveAtBat: vi.fn(), getHintBundle: vi.fn(), leaderboard: vi.fn(),
}));
vi.mock('../../../../../serverOriginalPrimaryLeaderboard', () => ({readOrNameOriginalPrimaryLeaderboard:mocks.leaderboard}));
vi.mock('../../../../../serverOriginalPrimaryAttemptGame', () => ({createServerOriginalPrimaryAttemptGame:mocks.game}));
vi.mock('../../../../../serverCreatorAccountAuth', () => ({
  creatorAuthConfiguration:mocks.config, creatorAuthClient:mocks.auth, inspectCreatorAccountSession:mocks.session,
}));
vi.mock('../../../../../getPacificDailyDateString', () => ({getPacificDailyDateString: () => '2026-12-22'}));
const DATE='2026-12-22', ID='daily-2026-12-22-editorial-abcdef01', ORIGIN='https://qa.example';
const SECRET='test-original-primary-transport-0123456789';
const ACCOUNT='acfa597c-c32a-4d52-8e6b-a3aaf19bbd08';
const credential=createOriginalPrimaryAttemptBrowserCredential(SECRET);
const card={status:'active',revision:1};
function post(action: string, body: unknown, cookie='', origin=ORIGIN, id=ID) {
  return POST(new NextRequest(ORIGIN+'/api/daily/original/'+id+'/'+action,{
    method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(body),
  }),{params:Promise.resolve({puzzleId:id,action})});
}
function cookie() { return credential.issue(ID,ORIGIN).setCookie.split(';')[0]!; }

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('ORIGINAL_PRIMARY_ATTEMPT_TRANSPORT_ENABLED','true');
  vi.stubEnv('ORIGINAL_PRIMARY_ATTEMPT_UI_ENABLED','true');
  vi.stubEnv('DAILY_ANONYMOUS_LEADERBOARD_FROM','2026-12-22');
  vi.stubEnv('DAILY_ANONYMOUS_LEADERBOARD_READ_ROLLBACK','false');
  vi.stubEnv('ORIGINAL_PRIMARY_ATTEMPT_NEW_STARTS_ENABLED','true');
  vi.stubEnv('ORIGINAL_PRIMARY_ATTEMPT_SECRET',SECRET);
  vi.stubEnv('ORIGINAL_PRIMARY_ATTEMPT_LEGACY_SECRETS_JSON','');
  mocks.game.mockResolvedValue({readScorecard:mocks.readScorecard,getBootstrap:mocks.getBootstrap,
    resolveAtBat:mocks.resolveAtBat,getHintBundle:mocks.getHintBundle});
  mocks.readScorecard.mockResolvedValue(card);
  mocks.resolveAtBat.mockResolvedValue({progressionToken:'signed-next'});
  mocks.config.mockReturnValue({origin:ORIGIN});
  mocks.auth.mockReturnValue({client:{},finish:(response:Response)=>response});
  mocks.session.mockResolvedValue({kind:'verified',id:ACCOUNT});
});
afterEach(() => vi.unstubAllEnvs());

describe('original Primary authenticated HTTP boundary',()=>{
  it('defaults off and rejects cross-origin or injected ownership fields before storage',async()=>{
    vi.stubEnv('ORIGINAL_PRIMARY_ATTEMPT_TRANSPORT_ENABLED','false');
    expect((await post('bootstrap',{date:DATE})).status).toBe(404);
    vi.stubEnv('ORIGINAL_PRIMARY_ATTEMPT_TRANSPORT_ENABLED','true');
    expect((await post('bootstrap',{date:DATE},'','https://other.example')).status).toBe(403);
    expect((await post('bootstrap',{date:DATE,accountId:ACCOUNT})).status).toBe(400);
    expect((await post('resolve',{progressionToken:'token',giveUp:true,accountId:ACCOUNT},cookie())).status).toBe(400);
    expect(mocks.game).not.toHaveBeenCalled();
  });
  it('requires cookie round trip, never allocates on scorecard read, and skips Auth for guests',async()=>{
    expect((await post('scorecard',{date:DATE})).status).toBe(404);
    const first=await post('bootstrap',{date:DATE});
    expect(first.status).toBe(428);
    expect(first.headers.get('set-cookie')).toContain('HttpOnly');
    expect(first.headers.get('set-cookie')).toContain('SameSite=Strict');
    expect(first.headers.get('cache-control')).toBe('private, no-store');
    expect(mocks.game).not.toHaveBeenCalled();
    mocks.readScorecard.mockResolvedValueOnce(null).mockResolvedValueOnce(card);
    const confirmed=await post('bootstrap',{date:DATE},first.headers.get('set-cookie')!.split(';')[0]!);
    expect(await confirmed.json()).toEqual(card);
    expect(mocks.getBootstrap).toHaveBeenCalledOnce();
    expect(mocks.game).toHaveBeenCalledWith(expect.objectContaining({puzzleId:ID,date:DATE,verifiedAccountId:null}));
    expect(mocks.session).not.toHaveBeenCalled();
  });
  it('uses only server-verified account ID and rejects Auth unavailability',async()=>{
    const header=cookie()+'; sb-fixture-auth-token=fixture';
    expect((await post('resolve',{progressionToken:'token',giveUp:true},header)).status).toBe(200);
    expect(mocks.game).toHaveBeenCalledWith(expect.objectContaining({verifiedAccountId:ACCOUNT}));
    mocks.game.mockClear();
    mocks.session.mockResolvedValue({kind:'unavailable'});
    expect((await post('resolve',{progressionToken:'token',giveUp:true},header)).status).toBe(503);
    expect(mocks.game).not.toHaveBeenCalled();
  });
  it('pauses new starts without disabling existing scorecards and rejects tampered cookies',async()=>{
    vi.stubEnv('ORIGINAL_PRIMARY_ATTEMPT_NEW_STARTS_ENABLED','false');
    expect((await post('bootstrap',{date:DATE})).status).toBe(404);
    expect((await post('bootstrap',{date:DATE},cookie())).status).toBe(200);
    expect((await post('resolve',{progressionToken:'token',giveUp:true},cookie())).status).toBe(200);
    mocks.readScorecard.mockResolvedValue(null);
    expect((await post('bootstrap',{date:DATE},cookie())).status).toBe(404);
    expect(mocks.getBootstrap).not.toHaveBeenCalled();
    expect((await post('resolve',{progressionToken:'token',giveUp:true},cookie()+'x')).status).toBe(403);
  });
});

describe('Original Primary scoped leaderboard',()=>{
  it('rejects client result identity and does not reserve on read/name',async()=>{
    expect((await post('name',{date:DATE,displayName:'Fan',submissionId:'other'},cookie())).status).toBe(400);
    expect((await post('leaderboard',{date:DATE,accountId:ACCOUNT},cookie())).status).toBe(400);
    expect((await post('name',{date:DATE,displayName:'Fan'})).status).toBe(403);
    mocks.readScorecard.mockResolvedValue(null);
    expect((await post('leaderboard',{date:DATE},cookie())).status).toBe(404);
    expect(mocks.getBootstrap).not.toHaveBeenCalled();
    expect(mocks.leaderboard).not.toHaveBeenCalled();
  });
  it('derives rank and name authority solely from the verified card',async()=>{
    const completed={status:'completed',comparisonResultId:'original-primary-3f3adba3-1405-4ffd-9cb9-082146a47814'};
    mocks.readScorecard.mockResolvedValue(completed);
    mocks.leaderboard.mockResolvedValue({ok:true,value:{totalEntries:0,leaders:[],ownEntry:null}});
    expect((await post('leaderboard',{date:DATE},cookie())).status).toBe(200);
    expect((await post('name',{date:DATE,displayName:'Fan'},cookie())).status).toBe(200);
    expect(mocks.leaderboard).toHaveBeenNthCalledWith(1,completed,{kind:'read'});
    expect(mocks.leaderboard).toHaveBeenNthCalledWith(2,completed,{kind:'submit',displayName:'Fan'});
    mocks.readScorecard.mockRejectedValue(Error('unauthorized'));
    expect((await post('name',{date:DATE,displayName:'Fan'},cookie())).status).toBe(503);
    expect(mocks.leaderboard).toHaveBeenCalledTimes(2);
  });
});
