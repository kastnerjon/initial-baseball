import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
vi.mock('server-only', () => ({}));
vi.mock('../../../serverCreatorAccountAuth', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../serverCreatorAccountAuth')>();
  return { ...actual, creatorAuthClient: vi.fn(() => ({
    client: {}, finish: (response: Response) => response,
  })), inspectCreatorAccountSession: vi.fn() };
});
vi.mock('../../../serverSupabaseClient', () => ({ createServerSupabaseClient: vi.fn(() => ({})) }));
vi.mock('../../../serverAccountGameResults', () => ({ readVerifiedAccountLineupResult: vi.fn() }));
vi.mock('../../../serverAccountCompletedLineup', () => ({ readAccountCompletedDetails: vi.fn() }));
const checkpointStatus=vi.hoisted(()=>vi.fn());
const customStatus=vi.hoisted(()=>vi.fn());
vi.mock('../../../serverCanonicalCustomAttempt',async original=>{const real=await original<typeof import('../../../serverCanonicalCustomAttempt')>();return {...real,readCanonicalCustomAttempt:customStatus};});
vi.mock('../../../supabasePrimaryDailyAccountCheckpointStore',()=>({createSupabasePrimaryDailyAccountCheckpointStore:()=>({})}));
vi.mock('../../../primaryDailyAccountCheckpointService',async importOriginal=>{
  const actual=await importOriginal<typeof import('../../../primaryDailyAccountCheckpointService')>();
  return {...actual,createPrimaryDailyAccountCheckpointService:()=>({status:checkpointStatus})};
});
import { readAccountCompletedDetails } from '../../../serverAccountCompletedLineup';
import { GET } from './route';
import { inspectCreatorAccountSession } from '../../../serverCreatorAccountAuth';
import { readVerifiedAccountLineupResult } from '../../../serverAccountGameResults';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
const origin = 'https://game.example';
const owner = '123e4567-e89b-42d3-a456-426614174099';
const other = '123e4567-e89b-42d3-a456-426614174098';
const daily = 'daily-2026-12-23-editorial-abcdef01';
const custom = 'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174097';
function req(id = daily, cookie = '', extra = '', host = origin) {
  return new NextRequest(host + '/api/account/game-context?lineupId=' + id + extra,
    { headers: { cookie } });
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('ACCOUNT_GAME_RESULTS_ENABLED','true');
  vi.stubEnv('PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED','false');
  checkpointStatus.mockResolvedValue(null);
  customStatus.mockResolvedValue(null);
  vi.stubEnv('CUSTOM_CANONICAL_ACCOUNT_ATTEMPTS_ENABLED','false');
  vi.stubEnv('CUSTOM_RESULT_ACCOUNT_LINKS_ENABLED','true');
  vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM','2026-12-23');
  vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED','true');
  vi.stubEnv('CREATOR_AUTH_ENABLED','true');
  vi.stubEnv('CREATOR_AUTH_SITE_URL',origin);
  vi.stubEnv('SUPABASE_URL','https://qa.supabase.co');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY','sb_publishable_test');
  vi.stubEnv('DAILY_PROGRESSION_SECRET','test-secret-for-account-open-1234567890');
  vi.mocked(inspectCreatorAccountSession).mockResolvedValue({ kind: 'verified', id: owner });
  vi.mocked(readVerifiedAccountLineupResult).mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());
describe('verified exact lineup open', () => {
  it('keeps guests free of Auth or database reads', async () => {
    const response = await GET(req());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ accountId: null, saveScope: 'guest', result: null });
    expect(inspectCreatorAccountSession).not.toHaveBeenCalled();
    expect(createServerSupabaseClient).not.toHaveBeenCalled();
    expect(readAccountCompletedDetails).not.toHaveBeenCalled();
  });
  it('reads both lineup families only for the verified account, with a stable owner-specific local scope', async () => {
    const cookie = 'sb-qa-auth-token=value';
    const a = await (await GET(req(daily,cookie))).json();
    const c = await (await GET(req(custom,cookie))).json();
    expect(a.accountId).toBe(owner);
    expect(a.saveScope).toMatch(/^[a-f0-9]{64}$/);
    expect(c.saveScope).toBe(a.saveScope);
    expect(readVerifiedAccountLineupResult).toHaveBeenCalledWith(expect.anything(),owner,daily);
    expect(readVerifiedAccountLineupResult).toHaveBeenCalledWith(expect.anything(),owner,custom);
    vi.mocked(inspectCreatorAccountSession).mockResolvedValue({kind:'verified',id:other});
    const b = await (await GET(req(daily,cookie))).json();
    expect(b.accountId).toBe(other);
    expect(b.saveScope).not.toBe(a.saveScope);
    expect(readAccountCompletedDetails).not.toHaveBeenCalled();
  });
  it('projects names only from an exact result belonging to the freshly verified owner', async () => {
    const result = { resultKey: 'custom_v2:123e4567-e89b-42d3-a456-426614174097', lineupId: custom,
      lineupTitle: 'My lineup', lineupNumber: null, lineupDate: null, rulesetVersion: 'points-v4' as const,
      recordedAt: '2026-12-23T01:00:00Z', points: 4, maximumPoints: 4, lineupLength: 1, strikeouts: 0,
      populationAdmitted: true, strikeLimit: 3 as const, atBats: [{ pitchNumber: 1, initials: 'AB',
        outcome: 'HR' as const, hintsRevealed: 0 as const, wrongGuesses: 0, resolution: 'correct' as const, score: 4 }] };
    vi.mocked(readVerifiedAccountLineupResult).mockResolvedValueOnce(result);
    vi.mocked(readAccountCompletedDetails).mockResolvedValueOnce({ resolvedNames: ['A Batter'], customSnapshot: null });
    const response = await GET(req(custom, 'sb-qa-auth-token=value'));
    expect(await response.json()).toMatchObject({ accountId: owner, completedDetails: { resolvedNames: ['A Batter'], customSnapshot: null } });
    expect(readAccountCompletedDetails).toHaveBeenCalledWith(expect.anything(), owner, result);
  });
  it('fails closed for unverified/malformed scope, selectors and inactive cohorts', async () => {
    const cookie = 'sb-qa-auth-token=value';
    expect((await GET(req(daily,cookie,'&accountId='+other))).status).toBe(400);
    expect((await GET(req(daily,cookie,'&lineupId='+custom))).status).toBe(400);
    expect((await GET(req('daily-2026-12-22-editorial-abcdef01',cookie))).status).toBe(404);
    expect((await GET(req(daily,cookie,'','https://foreign.example'))).status).toBe(404);
    vi.mocked(inspectCreatorAccountSession).mockResolvedValue({kind:'unavailable'});
    expect((await GET(req(daily,cookie))).status).toBe(503);
    expect(readVerifiedAccountLineupResult).not.toHaveBeenCalled();
    vi.stubEnv('ACCOUNT_GAME_RESULTS_ENABLED','false');
    expect((await GET(req())).status).toBe(404);
  });
});

it('returns only canonical checkpoint metadata to the verified owner and never queries it for guests or Custom',async()=>{
  vi.stubEnv('PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED','true');
  vi.stubEnv('ACCOUNT_ACTIVE_GAME_ADMISSIONS_PAUSED','true');
  const checkpoint={kind:'active',attemptId:other,revision:3};
  checkpointStatus.mockResolvedValue(checkpoint);
  const a=await (await GET(req(daily,'sb-qa-auth-token=value'))).json();
  expect(a.primaryCheckpoint).toEqual(checkpoint);
  expect(checkpointStatus).toHaveBeenCalledWith({verifiedAccountId:owner,puzzleId:daily,purpose:'ranked'});
  checkpointStatus.mockClear();
  expect((await (await GET(req())).json()).primaryCheckpoint).toBeUndefined();
  expect((await (await GET(req(custom,'sb-qa-auth-token=value'))).json()).primaryCheckpoint).toBeUndefined();
  expect(checkpointStatus).not.toHaveBeenCalled();
});

it('projects only verified Custom checkpoint identity and revision, never internal browser material',async()=>{
  vi.stubEnv('CUSTOM_CANONICAL_ACCOUNT_ATTEMPTS_ENABLED','true');
  customStatus.mockResolvedValue({kind:'account',accountId:owner,challengeId:custom,attemptId:other,
    revision:3,browserKeyDigest:'c'.repeat(64),cookieHeader:'private'});
  const c=await (await GET(req(custom,'sb-qa-auth-token=value'))).json();
  expect(c.customCheckpoint).toEqual({attemptId:other,revision:3});
  expect(JSON.stringify(c)).not.toContain('private');
  expect(JSON.stringify(c)).not.toContain('c'.repeat(64));
  expect(customStatus).toHaveBeenCalledWith(owner,custom,null,expect.anything());
  customStatus.mockClear();
  await GET(req(custom));await GET(req(daily,'sb-qa-auth-token=value'));
  expect(customStatus).not.toHaveBeenCalled();
});
