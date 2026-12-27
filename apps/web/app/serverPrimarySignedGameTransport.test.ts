import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';
vi.mock('server-only', () => ({}));
const mocks = vi.hoisted(() => ({
  auth: vi.fn(), runtime: vi.fn(), admit: vi.fn(), resolve: vi.fn(), hints: vi.fn(), submit: vi.fn(), db: vi.fn(), checkpoint:vi.fn(),
}));
vi.mock('./serverCreatorAccountAuth', async importOriginal => {
  const actual = await importOriginal<typeof import('./serverCreatorAccountAuth')>();
  return { ...actual, creatorAuthConfiguration: () => ({ origin: 'https://game.example', supabaseUrl: 'https://qa.supabase.co', key: 'test' }),
    creatorAuthClient: () => ({ client: {}, finish: (response: NextResponse) => response }),
    inspectCreatorAccountSession: mocks.auth };
});
vi.mock('./serverCanonicalRuntime', () => ({ createServerPrimarySignedRuntime: mocks.runtime }));
vi.mock('./primaryDailyCompletionService', () => ({ createPrimaryDailyCompletionService: () => ({ submit: mocks.submit }) }));
vi.mock('./serverSupabaseClient', () => ({ createServerSupabaseClient: mocks.db }));
vi.mock('./supabasePrimaryDailyCompletionStore', () => ({ createSupabasePrimaryDailyCompletionStore: () => ({}) }));
vi.mock('./supabasePrimaryDailyAccountCheckpointStore',()=>({createSupabasePrimaryDailyAccountCheckpointStore:()=>({})}));
vi.mock('./primaryDailyAccountCheckpointService',async importOriginal=>{
  const actual=await importOriginal<typeof import('./primaryDailyAccountCheckpointService')>();
  return {...actual,createPrimaryDailyAccountCheckpointService:()=>({resolve:mocks.checkpoint})};
});
import { handlePrimarySignedGameRequest } from './serverPrimarySignedGameTransport';
import { createDailyProgressionTokenCodec } from './dailyProgressionToken';
import { createPrimaryDailyProofCodec } from './primaryDailyAttemptProof';
import { createPrimaryGameRequestCredentials } from './primaryGameRequestCredentials';

const secret = 'signed-game-test-secret-1234567890';
const owner = '123e4567-e89b-42d3-a456-426614174099';
const other = '123e4567-e89b-42d3-a456-426614174098';
const date = '2026-12-23';
const id = 'daily-' + date + '-editorial-abcdef01';
const legacy = createDailyProgressionTokenCodec(secret);
const proofs = createPrimaryDailyProofCodec(secret);
const credentials = createPrimaryGameRequestCredentials(secret);
const claims = { version: 1 as const, rulesetVersion: 'points-v4' as const, puzzleId: id,
  puzzleDate: date, pitchNumber: 1, revealCount: 3 as const, strikeCount: 0 as const,
  outCount: 0 as const, completed: false };
const initial = legacy.sign(claims);
const auth = 'sb-qa-auth-token=account-a';
const url = 'https://game.example/api/daily/resolve';
function req(cookies = '', origin = 'https://game.example', marked = true, expected = cookies.includes('sb-qa-auth-token=') ? owner : 'guest') {
  return new Request(url, { method: 'POST', headers: { origin, 'content-type': 'application/json', cookie: cookies, ...(marked ? { 'x-ib-game-protocol': 'signed-v1', 'x-expected-account-id': expected } : {}) } });
}
function browserFrom(response: NextResponse) {
  return response.headers.get('set-cookie')!.match(/ib-primary-game-browser-v1=[^;,]+/)![0];
}
function sessionFrom(response: NextResponse) {
  return response.headers.get('set-cookie')!.match(/ib-primary-game-session-v1=[^;,]+/)![0];
}
function tokenFor(browser: string, account: string | null, checkpointed?: true) {
  return proofs.sign(proofs.mint({ puzzleId: id, puzzleDate: date, purpose: 'ranked', startedAt: Date.now(),
    progressionToken: initial, browserDigest: credentials.browser(browser, url, false).browserDigest, verifiedAccountId: account, ...(checkpointed ? {checkpointed} : {}) }));
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('DAILY_PROGRESSION_SECRET', secret);
  vi.stubEnv('PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED','false');
  vi.stubEnv('ACCOUNT_GAME_RESULTS_ENABLED','true');
  vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM', date);
  vi.stubEnv('DAILY_ANONYMOUS_LEADERBOARD_FROM', date);
  vi.stubEnv('DAILY_ANONYMOUS_LEADERBOARD_READ_ROLLBACK', 'false');
  mocks.auth.mockResolvedValue({ kind: 'verified', id: owner });
  mocks.runtime.mockResolvedValue({ admitAndResolve: mocks.admit, resolveAtBat: mocks.resolve, getHintBundle: mocks.hints });
  mocks.admit.mockResolvedValue({ result: 'admitted' });
  mocks.resolve.mockResolvedValue({ result: 'resolved' });
  mocks.submit.mockResolvedValue({ status: 'created', eligible: true, submissionId: 'signed-result' });
});
afterEach(() => vi.unstubAllEnvs());
describe('signed game HTTP boundary', () => {
  it('leaves legacy disabled and old cohorts untouched; never downgrades signed tokens', async () => {
    vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM', '');
    expect(await handlePrimarySignedGameRequest(req('', 'https://game.example', false), 'resolve', { progressionToken: 'legacy' })).toBeNull();
    const browser = credentials.browser(null, url, true).setCookie!.split(';')[0]!;
    expect((await handlePrimarySignedGameRequest(req(browser), 'resolve', { progressionToken: tokenFor(browser, null) }))?.status).toBe(409);
    vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM', '2026-12-24');
    expect(await handlePrimarySignedGameRequest(req('', 'https://game.example', false), 'resolve', { progressionToken: initial })).toBeNull();
    expect(mocks.runtime).not.toHaveBeenCalled();
  });
  it('binds on the existing first guess, keeps ordinary same-session guesses local, and freshly verifies final sync', async () => {
    expect((await handlePrimarySignedGameRequest(req(auth, 'https://game.example', false), 'resolve', { progressionToken: initial, giveUp: true }))?.status).toBe(409);
    expect(mocks.auth).not.toHaveBeenCalled();
    const first = (await handlePrimarySignedGameRequest(req(auth), 'resolve', { progressionToken: initial, giveUp: true }))!;
    expect(first.status).toBe(200);
    expect(mocks.admit).toHaveBeenCalledWith({ progressionToken: initial, giveUp: true }, { purpose: 'ranked', verifiedAccountId: owner });
    const browser = browserFrom(first), session = sessionFrom(first), cookies = [auth, browser, session].join('; ');
    const token = tokenFor(browser, owner);
    expect((await handlePrimarySignedGameRequest(req(cookies), 'resolve', { progressionToken: token, giveUp: true }))?.status).toBe(200);
    expect(mocks.auth).toHaveBeenCalledTimes(1);
    expect(mocks.resolve).toHaveBeenCalledTimes(1);
    expect(mocks.db).not.toHaveBeenCalled();
    expect((await handlePrimarySignedGameRequest(req(cookies), 'complete', { progressionToken: token }))?.status).toBe(200);
    expect(mocks.auth).toHaveBeenCalledTimes(2);
    expect(mocks.submit).toHaveBeenCalledWith(token, owner);
    expect(mocks.db).toHaveBeenCalledTimes(1);
  });
  it('never claims a guest when they log in; rejects missing browser, switched account, stale legacy and cross-origin', async () => {
    const first = (await handlePrimarySignedGameRequest(req(), 'resolve', { progressionToken: initial, giveUp: true }))!;
    const browser = browserFrom(first);
    expect(mocks.auth).not.toHaveBeenCalled();
    const guest = tokenFor(browser, null), account = tokenFor(browser, owner);
    expect((await handlePrimarySignedGameRequest(req(browser + '; ' + auth), 'complete', { progressionToken: guest }))?.status).toBe(200);
    expect(mocks.submit).toHaveBeenCalledWith(guest, null);
    expect(mocks.auth).not.toHaveBeenCalled();
    expect((await handlePrimarySignedGameRequest(req(auth), 'resolve', { progressionToken: account, giveUp: true }))?.status).not.toBe(200);
    expect((await handlePrimarySignedGameRequest(req(browser), 'resolve', { progressionToken: account, giveUp: true }))?.status).toBe(409);
    mocks.auth.mockResolvedValue({ kind: 'verified', id: other });
    expect((await handlePrimarySignedGameRequest(req(browser + '; sb-qa-auth-token=account-b'), 'resolve', { progressionToken: account, giveUp: true }))?.status).not.toBe(200);
    expect((await handlePrimarySignedGameRequest(req(), 'resolve', { progressionToken: legacy.sign({ ...claims, pitchNumber: 2 }), giveUp: true }))?.status).toBe(400);
    expect((await handlePrimarySignedGameRequest(req('', 'https://foreign.example'), 'resolve', { progressionToken: initial, giveUp: true }))?.status).toBe(403);
    expect(mocks.resolve).not.toHaveBeenCalled();
  });
});

it('rejects an initial request rendered for a different account or guest before admission', async () => {
  expect((await handlePrimarySignedGameRequest(req(auth, 'https://game.example', true, other),
    'resolve', { progressionToken: initial, giveUp: true }))?.status).toBe(409);
  expect((await handlePrimarySignedGameRequest(req(auth, 'https://game.example', true, 'guest'),
    'resolve', { progressionToken: initial, giveUp: true }))?.status).toBe(409);
  expect((await handlePrimarySignedGameRequest(req('', 'https://game.example', true, owner),
    'resolve', { progressionToken: initial, giveUp: true }))?.status).toBe(409);
  expect(mocks.admit).not.toHaveBeenCalled();
  expect(mocks.runtime).not.toHaveBeenCalled();
});

it('routes only verified account resolutions through canonical CAS and never downgrades marked proofs',async()=>{
  vi.stubEnv('PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED','true');
  mocks.checkpoint.mockResolvedValue({kind:'committed',revision:1,result:{result:'canonical'}});
  const first=(await handlePrimarySignedGameRequest(req(auth),'resolve',{progressionToken:initial,giveUp:true}))!;
  expect(await first.json()).toEqual({result:'canonical'});
  expect(mocks.checkpoint).toHaveBeenCalledWith({verifiedAccountId:owner,puzzleId:id,purpose:'ranked'},expect.any(String),
    {progressionToken:initial,giveUp:true},expect.anything(),false);
  expect(mocks.admit).not.toHaveBeenCalled();
  const browser=browserFrom(first);
  const token=tokenFor(browser,owner,true);
  vi.stubEnv('PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED','false');
  mocks.checkpoint.mockResolvedValue({kind:'conflict'});
  const conflict=(await handlePrimarySignedGameRequest(req([auth,browser].join('; ')),'resolve',{progressionToken:token,giveUp:true}))!;
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toEqual({error:'game_conflict'});
  expect(mocks.resolve).not.toHaveBeenCalled();
  vi.stubEnv('PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED','true');
  const guest=(await handlePrimarySignedGameRequest(req(),'resolve',{progressionToken:initial,giveUp:true}))!;
  expect(guest.status).toBe(200);
  expect(mocks.admit).toHaveBeenCalledWith({progressionToken:initial,giveUp:true},{purpose:'ranked',verifiedAccountId:null});
});

it('pauses new account starts without routing them to browser-only admission',async()=>{
  vi.stubEnv('PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED','true');
  vi.stubEnv('ACCOUNT_ACTIVE_GAME_ADMISSIONS_PAUSED','true');
  mocks.checkpoint.mockResolvedValue({kind:'paused'});
  const blocked=(await handlePrimarySignedGameRequest(req(auth),'resolve',{progressionToken:initial,giveUp:true}))!;
  expect(blocked.status).toBe(503);
  expect(await blocked.json()).toEqual({error:'account_admissions_paused'});
  expect(mocks.checkpoint).toHaveBeenCalledWith({verifiedAccountId:owner,puzzleId:id,purpose:'ranked'},expect.any(String),
    {progressionToken:initial,giveUp:true},expect.anything(),true);
  expect(mocks.admit).not.toHaveBeenCalled();
  expect((await handlePrimarySignedGameRequest(req(),'resolve',{progressionToken:initial,giveUp:true}))?.status).toBe(200);
  expect(mocks.admit).toHaveBeenCalledWith({progressionToken:initial,giveUp:true},{purpose:'ranked',verifiedAccountId:null});
});
