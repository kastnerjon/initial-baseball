import { NextRequest, NextResponse } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { user, finish } = vi.hoisted(() => ({ user: vi.fn(), finish: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@supabase/ssr', () => ({
  createServerClient: (_url: string, _key: string, options: {cookies:{setAll: typeof finish}}) => {
    finish.mockImplementation(() => options.cookies.setAll([{ name:'test-refresh', value:'renewed' }]));
    return { auth: { getUser: user } };
  },
}));
import { GET } from './route';
import { DISCOVER_RESULT_LIMIT } from '../../../../discoverCompletions';

const site = 'https://game.example';
const url = site + '/api/account/results/discover';
const id = '123e4567-e89b-42d3-a456-426614174099';
const puzzleId = 'daily-2026-12-28-editorial-0123abcd';
const custom = 'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174077';
const cookie = 'sb-qa-auth-token=synthetic';
const get = (headers = {}, path = url) => GET(new NextRequest(path, { headers:{cookie, ...headers} }));
const read = vi.fn();
const primary = { puzzle_id:puzzleId, puzzle_date:'2026-12-28', number:246 };
const linked = { result:{ challenge_id:custom, issued:{ schema_version:2 } } };
const reply = (rows: unknown[], total = rows.length) => Response.json(rows, {
  headers:{ 'content-range': '0-' + (rows.length - 1) + '/' + total },
});
beforeEach(() => {
  for (const flag of ['ACCOUNT_GAME_RESULTS_ENABLED','CREATOR_AUTH_ENABLED','CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED'])
    vi.stubEnv(flag, 'true');
  vi.stubEnv('CREATOR_AUTH_SITE_URL', site);
  vi.stubEnv('SUPABASE_URL','https://qa.supabase.co');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY','synthetic');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','synthetic');
  vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM','2026-12-23');
  user.mockImplementation(async () => {
    finish();
    return {data:{user:{id, email_confirmed_at:'2026-12-22T00:00:00Z'}}};
  });
  vi.stubGlobal('fetch', read.mockImplementation(async (input: string) =>
    reply(input.toString().includes('primary_daily_') ? [primary] : [linked])));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

it('accepts no selectors and rejects disabled, cross-origin or invalid cookie reads before auth', async () => {
  expect((await get({},url+'?accountId='+id)).status).toBe(404);
  expect((await get({},url.replace(site,'https://other.example'))).status).toBe(404);
  expect((await get({origin:'https://other.example'})).status).toBe(403);
  expect((await get({'sec-fetch-site':'cross-site'})).status).toBe(403);
  expect((await get({cookie:cookie+'; '+cookie})).status).toBe(503);
  expect((await get({cookie:''})).status).toBe(401);
  vi.stubEnv('ACCOUNT_GAME_RESULTS_ENABLED','false');
  expect((await get()).status).toBe(404);
  expect(user).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it('keeps an unavailable session distinct from a guest and never reads their results', async () => {
  user.mockResolvedValueOnce({data:{user:null}}).mockRejectedValueOnce(new Error('sensitive'));
  const guest = await get();
  expect(guest.status).toBe(401);
  expect(await guest.json()).toEqual({error:'authentication_required'});
  const unavailable = await get();
  expect(unavailable.status).toBe(503);
  expect(await unavailable.text()).not.toContain('sensitive');
  expect(read).not.toHaveBeenCalled();
});

it('runs the actual query builder for the verified owner, selecting only account completion metadata', async () => {
  const response = await get({'x-expected-account-id':'not-an-owner'});
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.cookies.has('test-refresh')).toBe(true);
  expect(await response.json()).toEqual({ accountId:id,
    daily:[{puzzleId, puzzleDate:primary.puzzle_date, puzzleNumber:246}], custom:[custom] });
  expect(read).toHaveBeenCalledTimes(2);
  for (const [input] of read.mock.calls) {
    const request = new URL(input);
    const query = Object.fromEntries(request.searchParams);
    expect(query.account_id).toBe('eq.' + id);
    expect(query.limit).toBe(String(DISCOVER_RESULT_LIMIT));
    if (request.pathname.endsWith('primary_daily_signed_completions')) {
      expect(query).toMatchObject({account_bound:'eq.true',ruleset_version:'eq.points-v4',
        puzzle_date:'gte.2026-12-23',select:'puzzle_id,puzzle_date,number:result_row->puzzle_number'});
      expect(query.eligible).toBeUndefined();
    } else {
      expect(request.pathname).toMatch(/custom_result_account_links$/);
      expect(query).toMatchObject({'result.schema_version':'eq.2','result.ruleset_version':'eq.points-v4',
        'result.issued.schema_version':'eq.2','result.issued.ruleset_version':'eq.points-v4'});
      expect(query.select).toBe('result:custom_nine_completed_results!inner(challenge_id,issued:custom_nine_issued_challenges!inner(schema_version))');
    }
  }
});

it('disables each source independently', async () => {
  vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED','false');
  expect((await (await get()).json()).custom).toEqual([]);
  vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM','');
  vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED','true');
  expect((await (await get()).json()).daily).toEqual([]);
  expect(read).toHaveBeenCalledTimes(2);
});

it('fails closed for truncation, mismatched identities, malformed joins or failed reads and finishes Auth', async () => {
  for (const bad of [{result:null},{result:{challenge_id:custom,issued:null}}]) {
    read.mockResolvedValueOnce(reply([primary])).mockResolvedValueOnce(reply([bad]));
    expect((await get()).status).toBe(503);
  }
  for (const bad of [reply([primary],501),reply(Array(DISCOVER_RESULT_LIMIT+1).fill(primary)),reply([{...primary,puzzle_date:'2026-12-27'}]),
    reply([{...primary,number:'246'}]),new NextResponse('sensitive',{status:403})]) {
    read.mockResolvedValueOnce(bad);
    const response = await get();
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.cookies.has('test-refresh')).toBe(true);
    expect(await response.json()).toEqual({error:'results_unavailable'});
  }
});
