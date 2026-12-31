import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
vi.mock('server-only', () => ({}));
vi.mock('../../../serverCreatorAccountAuth', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../serverCreatorAccountAuth')>();
  return { ...actual, creatorAuthClient: vi.fn(() => ({
    client: {}, finish: (response: Response) => { response.headers.set('cache-control', 'private, no-store'); return response; },
  })), inspectCreatorAccountSession: vi.fn() };
});
vi.mock('../../../serverSupabaseClient', () => ({ createServerSupabaseClient: vi.fn(() => ({})) }));
vi.mock('../../../serverAccountGameResults', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../serverAccountGameResults')>();
  return { ...actual, listVerifiedAccountGameResults: vi.fn() };
});
vi.mock('../../../serverDiscoverCompletions', () => ({ readDiscoverCompletions: vi.fn() }));
import { readDiscoverCompletions } from '../../../serverDiscoverCompletions';
import { GET } from './route';
import { inspectCreatorAccountSession } from '../../../serverCreatorAccountAuth';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
import { listVerifiedAccountGameResults } from '../../../serverAccountGameResults';

const origin = 'https://game.example';
const owner = '123e4567-e89b-42d3-a456-426614174099';
const other = '123e4567-e89b-42d3-a456-426614174098';
function request(query = '', scope = owner, host = origin, requestOrigin = origin) {
  return new NextRequest(host + '/api/account/results' + query,
    { headers: { 'x-expected-account-id': scope, origin: requestOrigin } });
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('ACCOUNT_GAME_RESULTS_ENABLED', 'true');
  vi.stubEnv('CREATOR_AUTH_ENABLED', 'true');
  vi.stubEnv('CREATOR_AUTH_SITE_URL', origin);
  vi.stubEnv('SUPABASE_URL', 'https://qa.supabase.co');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.mocked(inspectCreatorAccountSession).mockReset().mockResolvedValue({ kind: 'verified', id: owner });
  vi.mocked(listVerifiedAccountGameResults).mockReset().mockResolvedValue({ results: [], nextCursor: null, stats: { games: 0, points: 0, maximumPoints: 0, atBats: 0, strikeouts: 0 } });
});
afterEach(() => vi.unstubAllEnvs());
it('fails closed for disabled route, foreign origin, stale account, or injected selector', async () => {
  vi.stubEnv('ACCOUNT_GAME_RESULTS_ENABLED', 'false');
  expect((await GET(request())).status).toBe(404);
  vi.stubEnv('ACCOUNT_GAME_RESULTS_ENABLED', 'true');
  expect((await GET(request('', owner, 'https://other.example'))).status).toBe(404);
  expect((await GET(request('', owner, origin, 'https://other.example'))).status).toBe(403);
  expect((await GET(request('', other))).status).toBe(409);
  expect((await GET(request('?accountId=' + other))).status).toBe(404);
  expect((await GET(request('?cursor=invalid'))).status).toBe(404);
  expect((await GET(request('?cursor=x&cursor=y'))).status).toBe(404);
  expect(createServerSupabaseClient).not.toHaveBeenCalled();
});
it('denies guests and unavailable Auth without a private read', async () => {
  vi.mocked(inspectCreatorAccountSession).mockResolvedValueOnce({ kind: 'guest' });
  expect((await GET(request())).status).toBe(401);
  vi.mocked(inspectCreatorAccountSession).mockResolvedValueOnce({ kind: 'unavailable' });
  expect((await GET(request())).status).toBe(503);
  expect(listVerifiedAccountGameResults).not.toHaveBeenCalled();
});
it('reads only the freshly verified owner and returns no-store responses', async () => {
  const response = await GET(request());
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.json()).toEqual({ results: [], nextCursor: null, stats: { games: 0, points: 0, maximumPoints: 0, atBats: 0, strikeouts: 0 } });
  expect(listVerifiedAccountGameResults).toHaveBeenCalledWith(expect.anything(), owner, null);
  vi.mocked(listVerifiedAccountGameResults).mockRejectedValueOnce(new Error('PRIVATE SQL'));
  expect(await (await GET(request())).json()).toEqual({ error: 'results_unavailable' });
});

it('includes progress only on the verified first page and preserves history when the projection fails',async()=>{
  vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM','2026-12-23');
  vi.stubEnv('PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED','true');
  const foreign=request();
  foreign.headers.set('sec-fetch-site','cross-site');
  expect((await GET(foreign)).status).toBe(403);
  expect((await GET(request('',other))).status).toBe(409);
  const cursor='2026-12-24T12:00:00Z|custom_v2|'+other;
  expect((await GET(request('?cursor='+encodeURIComponent(cursor)))).status).toBe(200);
  expect(readDiscoverCompletions).not.toHaveBeenCalled();
  const progress={accountId:owner,daily:[],custom:[],active:[]};
  vi.mocked(readDiscoverCompletions).mockResolvedValueOnce(progress).mockRejectedValueOnce(new Error('private'));
  const response=await GET(request());
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect((await response.json()).progress).toEqual(progress);
  expect(readDiscoverCompletions).toHaveBeenCalledWith(owner);
  const degraded=await GET(request());
  expect(degraded.status).toBe(200);
  expect(await degraded.json()).toMatchObject({progress:null,results:[],stats:{games:0}});
});
