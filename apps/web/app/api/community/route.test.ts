import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { rpc, user } = vi.hoisted(() => ({ rpc: vi.fn(), user: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('../../serverSupabaseClient', () => ({ createServerSupabaseClient: () => ({ rpc }) }));
vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({ auth: { getUser: user } }),
}));
import { GET, POST } from './route';

const origin = 'https://example.test';
const url = origin + '/api/community';
const puzzleId = 'custom-lineup-v2-629e3661-2b75-4fba-9c67-d068565efae4';
const preview = { title: 'Mets lefties', creator: 'Yaakov' };
const submit = { action: 'publish', puzzleId, revision: 0, ...preview };
const asOf = '2026-12-27T00:00:00.000Z';
const item = { puzzleId, ...preview, atBats: 9, publishedAt: asOf, plays: 0, weekPlays: 0, average: null };

function post(body: unknown, from = origin) {
  return POST(new NextRequest(url, {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin: from },
  }));
}
const respond = (data: unknown) => rpc.mockReturnValueOnce({ abortSignal: async () => ({ data }) });
beforeEach(() => {
  for (const flag of ['COMMUNITY_LINEUPS_ENABLED', 'CREATOR_AUTH_ENABLED', 'ACCOUNT_PROFILE_ENABLED',
    'CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED', 'CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED']) vi.stubEnv(flag, 'true');
  vi.stubEnv('CREATOR_AUTH_SITE_URL', origin);
  vi.stubEnv('SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'test');
  user.mockResolvedValue({ data: { user: { id: 'verified', email_confirmed_at: asOf } } });
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it('keeps both routes closed by default and checks the binding', async () => {
  expect((await GET(new NextRequest('https://wrong.test/api/community'))).status).toBe(404);
  vi.stubEnv('COMMUNITY_LINEUPS_ENABLED', '');
  expect((await GET(new NextRequest(url))).status).toBe(404);
  expect((await post(submit)).status).toBe(404);
  expect(rpc).not.toHaveBeenCalled();
});
it('projects only public aggregates from one bounded read with no sign-in or public cache', async () => {
  respond({ asOf, items: [{ ...item, answers: ['secret'], owner_id: 'secret' }] });
  const response = await GET(new NextRequest(url));
  expect(await response.json()).toEqual({ asOf, items: [item] });
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(user).not.toHaveBeenCalled();
});
it('fails closed on malformed metadata, impossible scores, large responses or failed reads', async () => {
  for (const items of [[{ ...item, creator: 'mail@example.test' }], [{ ...item, average: 37, plays: 1 }],
    [{ ...item, puzzleId: '../spoiler' }], Array(51).fill(item), null]) {
    respond({ asOf, items });
    expect((await GET(new NextRequest(url))).status).toBe(503);
  }
});
it('rejects spoofed, cross-origin, malformed and oversized commands before auth', async () => {
  expect((await post(submit, 'https://other.test')).status).toBe(403);
  for (const input of [{ ...submit, accountId: 'spoof' }, { ...submit, action: 'approve' }, { ...submit, action: 'submit' },
    { ...submit, creator: 'foo@bar' }, { ...submit, revision: -1 }, { ...submit, title: 'a'.repeat(1200) },
    { action: 'report', puzzleId, reason: 'other' }]) expect((await post(input)).status).toBe(400);
  expect(user).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
it('requires a verified session, binds preview to server identity and strips private fields', async () => {
  user.mockResolvedValueOnce({ data: { user: null } });
  expect((await post(submit)).status).toBe(401);
  expect(rpc).not.toHaveBeenCalled();
  const published = { state: 'public', revision: 1, ...preview };
  respond({ ...published, owner_id: 'never returned' });
  expect(await (await post(submit)).json()).toEqual(published);
  expect(rpc).toHaveBeenCalledWith('community_owner_v2', {
    p_puzzle: puzzleId, p_owner: 'verified', p_action: 'submit', p_revision: 0,
    p_title: preview.title, p_creator: preview.creator,
  });
});
it('preserves withdrawal conflicts, report limits and retry states', async () => {
  respond({ error: 'stale' });
  expect((await post({ action: 'unlist', puzzleId, revision: 1 })).status).toBe(409);
  respond('limit');
  expect((await post({ action: 'report', puzzleId, reason: 'spam' })).status).toBe(429);
  expect(rpc).toHaveBeenLastCalledWith('report_community_v1', {
    p_puzzle: puzzleId, p_reporter: 'verified', p_reason: 'spam',
  });
  respond(null);
  expect((await post({ action: 'status', puzzleId })).status).toBe(404);
});
it('bounds platform bursts before Auth and clears the short-lived limit', async () => {
  vi.stubEnv('VERCEL', '1');
  vi.useFakeTimers();
  try {
    const request = () => GET(new NextRequest(url, { headers: { 'x-vercel-forwarded-for': '192.0.2.1' } }));
    rpc.mockReturnValue({ abortSignal: async () => ({ data: { asOf, items: [] } }) });
    for (let i = 0; i < 60; i++) expect((await request()).status).toBe(200);
    expect((await request()).status).toBe(429);
    vi.advanceTimersByTime(60001);
    expect((await request()).status).toBe(200);
  } finally { vi.useRealTimers(); }
});

const key = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const creators = url + '?view=creators';
const creatorUrl = creators + '&creator=' + key;
const byline = { ...item, creatorKey: key };
it('projects current creator rows only and never accepts external cursors', async () => {
  for (const path of [url+'?creator='+key, creators+'&creator=', creatorUrl+'&creator='+key,
    creators+'&view=creators', creators+'&afterId='+puzzleId, creators+'&creator=Yaakov']) {
    expect((await GET(new NextRequest(path))).status).toBe(404);
  }
  expect(rpc).not.toHaveBeenCalled();
  respond({ asOf, items: [{ ...byline, owner_id:'private', answers:['secret'] }], nextCursor:null });
  const response = await GET(new NextRequest(creatorUrl));
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.json()).toEqual({ asOf, items:[byline] });
  expect(rpc).toHaveBeenCalledWith('community_browse_v1',expect.objectContaining({p_creator_key:key}));
  expect(user).not.toHaveBeenCalled();
  respond({ asOf, items:[], nextCursor:null });
  expect(await (await GET(new NextRequest(creatorUrl))).json()).toEqual({asOf,items:[]});
});
it('rejects mismatched keys, duplicate rows, impossible dates and partial snapshots', async () => {
  for (const items of [[item],[{...byline,creatorKey:key.replace('a','b')}],[byline,byline],
    [{...byline,publishedAt:'2026-12-28T00:00:00Z'}]]) {
    respond({asOf,items,nextCursor:null});
    expect((await GET(new NextRequest(creatorUrl))).status).toBe(503);
  }
  respond({asOf,items:[byline],nextCursor:{asOf,afterAt:asOf}});
  expect((await GET(new NextRequest(creators))).status).toBe(503);
});
it('preserves microseconds and creator scope through a bounded traversal', async () => {
  const cutoff = '2026-12-27T00:00:00.123456+00:00';
  const afterAt = '2026-12-27T00:00:00.123455+00:00';
  const items = Array.from({length:20},(_,i)=>({...byline,publishedAt:afterAt,
    puzzleId:puzzleId.slice(0,-2)+String(i).padStart(2,'0')}));
  const afterId = items[19]!.puzzleId;
  respond({asOf:cutoff,items,nextCursor:{asOf:cutoff,afterAt,afterId}});
  respond({asOf:cutoff,items:[byline],nextCursor:null});
  const result = await GET(new NextRequest(creatorUrl));
  expect(result.status).toBe(200);
  expect((await result.json()).items).toHaveLength(21);
  expect(rpc).toHaveBeenLastCalledWith('community_browse_v1',{
    p_creator_key:key,p_as_of:cutoff,p_after_at:afterAt,p_after_id:afterId,
  });
});

const picks = () => GET(new NextRequest(url + '?view=highlights'));
const enablePicks = () => {
  for (const flag of ['OFFICIAL_DAILY_EDITION_ARCHIVE_ENABLED','OFFICIAL_DAILY_EDITION_PRACTICE_UI_ENABLED',
    'OFFICIAL_DAILY_EDITION_HTTP_ENABLED','OFFICIAL_DAILY_EDITION_PRIVATE_RUNTIME_ENABLED',
    'OFFICIAL_DAILY_EDITION_CHOICE_ENABLED','OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED',
    'OFFICIAL_DAILY_EDITION_COMPETITIVE_HTTP_ENABLED','OFFICIAL_DAILY_COMPETITIVE_UI_QA']) vi.stubEnv(flag,'true');
  vi.stubEnv('VERCEL_ENV','preview');
};
const customPick = { ...item, creatorKey:'de0c2065-005c-4daf-9c7b-51932937e87d', plays: 4 };
const themedPick = { puzzle_id: 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08',
  puzzle_date: '2026-12-07', puzzle_number: 225, title:'Another nine', edition_number:2, edition_key:'another-nine',
  competition_mode:'ranked', schema_version:1,ruleset_version:'points-v4',plays:3 };

it('reads at most three public picks without an account, a public cache or private metadata', async () => {
  enablePicks();
  vi.useFakeTimers().setSystemTime(new Date('2026-12-29T07:15:00Z'));
  try {
    respond({ kind:'hot', items:[{ ...customPick, account_id:'private' }, { ...themedPick, clue_snapshot:'private' }] });
    const response = await picks();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toEqual({ kind:'hot', items:[
      { puzzleId, ...preview, creatorKey:customPick.creatorKey, publishedAt:asOf, atBats:9, plays:4 },
      { puzzleId:themedPick.puzzle_id, title:themedPick.title, puzzleDate:'2026-12-07', puzzleNumber:225, plays:3 },
    ] });
    expect(rpc).toHaveBeenCalledWith('discover_highlights_v1', {
      p_first_day:'2026-12-06',p_last_day:'2026-12-28',p_ranked_ids:null,
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(user).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});
it('preserves archive admission, rejects extra inputs and fails closed on invalid highlights', async () => {
  enablePicks();
  vi.stubEnv('OFFICIAL_DAILY_EDITION_ARCHIVE_ENABLED','false');
  expect((await picks()).status).toBe(404);
  enablePicks();
  expect((await GET(new NextRequest(url+'?view=highlights&count=99'))).status).toBe(404);
  expect(rpc).not.toHaveBeenCalled();
  for (const items of [[customPick],[customPick,customPick],[customPick,{...themedPick,edition_number:1}],
    [customPick,{...themedPick,competition_mode:'legacy-practice'}],[customPick,{...themedPick,puzzle_date:'2099-12-31'}],
    [customPick,{...themedPick,plays:0}],[customPick,{...themedPick,puzzle_number:7}],
    [customPick,customPick,customPick,customPick]]) {
    respond({kind:'hot',items});
    expect((await picks()).status).toBe(503);
  }
  vi.stubEnv('OFFICIAL_DAILY_COMPETITIVE_UI_QA','false');
  respond({kind:'recent',items:[themedPick]});
  expect((await picks()).status).toBe(503);
  respond({kind:'recent',items:[{ ...customPick,publishedAt:'2026-12-06T12:00:00Z' }]});
  expect((await (await picks()).json()).items[0].plays).toBeNull();
  expect(rpc).toHaveBeenLastCalledWith('discover_highlights_v1',expect.objectContaining({p_ranked_ids:[]}));
});

const ranked = url + '?view=ranked';
it('requires an exact opt-in, both catalogs, the configured origin and no client selectors for full rankings', async () => {
  enablePicks();
  const hidden = async (path = ranked) => expect((await GET(new NextRequest(path))).status).toBe(404);
  for (const value of [undefined, 'false', 'TRUE']) {
    vi.stubEnv('DISCOVER_RANKED_LINEUPS_ENABLED', value);
    await hidden();
  }
  vi.stubEnv('DISCOVER_RANKED_LINEUPS_ENABLED', 'true');
  for (const path of [ranked.replace('example.test','wrong.test'), ranked+'&view=ranked', ranked+'&page=2',
    ranked+'&creator='+key, ranked+'&puzzleId='+puzzleId]) await hidden(path);
  for (const flag of ['COMMUNITY_LINEUPS_ENABLED', 'OFFICIAL_DAILY_EDITION_ARCHIVE_ENABLED']) {
    vi.stubEnv(flag, 'false');
    await hidden();
    vi.stubEnv(flag, 'true');
  }
  expect(rpc).not.toHaveBeenCalled();
});

it('shares the community rate limit, keeps ranks uncached and returns only generic errors', async () => {
  enablePicks();
  vi.stubEnv('DISCOVER_RANKED_LINEUPS_ENABLED','true');
  vi.stubEnv('VERCEL','1');
  vi.useFakeTimers().setSystemTime(new Date('2027-01-04T20:00Z'));
  const request = (path: string) => GET(new NextRequest(path, { headers: { 'x-vercel-forwarded-for': '192.0.2.17' } }));
  try {
    const row = { puzzleId, ...preview, creatorKey: key, publishedAt: asOf, atBats: 9 };
    respond({ kind:'recent', items:[row] });
    respond({asOf,items:[item]});
    const response = await request(ranked);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toEqual({ kind:'recent', items:[{ ...row, plays:null, rank:null, lifetimePlays:0 }] });
    expect(rpc).toHaveBeenCalledWith('discover_lineups_v2',expect.objectContaining({ p_current_primary_id:null }));
    respond({ kind:'recent', items:[{ ...row, owner_id:'private' }] });
    const failed = await request(ranked);
    expect(failed.status).toBe(503);
    expect(failed.headers.get('cache-control')).toContain('no-store');
    expect(await failed.json()).toEqual({ error:'unavailable' });
    rpc.mockReturnValue({ abortSignal: async () => ({ data:{ kind:'recent',items:[] } }) });
    for (let i = 0; i < 58; i++) expect((await request(url+'?view=highlights')).status).toBe(200);
    expect((await request(ranked)).status).toBe(429);
    expect(rpc.mock.calls.filter(([name])=>name!=='community_directory_v1')).toHaveLength(60);
    expect(rpc).toHaveBeenCalledTimes(61);
    expect(user).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});
