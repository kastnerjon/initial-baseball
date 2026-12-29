import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { user, rpc, from, eq, profile } = vi.hoisted(() => ({
  user: vi.fn(), rpc: vi.fn(), from: vi.fn(), eq: vi.fn(), profile: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('../../../serverSupabaseClient', () => ({ createServerSupabaseClient: () => ({ from, rpc }) }));
vi.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth: { getUser: user } }) }));
import { GET } from './route';

const site = 'https://game.example';
const url = site + '/api/account/public-lineups';
const accountId = '123e4567-e89b-42d3-a456-426614174099';
const creatorKey = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const asOf = '2026-12-29T10:00:00.000Z';
const item = { creatorKey, puzzleId: 'custom-lineup-v2-629e3661-2b75-4fba-9c67-d068565efae4',
  creator: 'Sam', title: 'Queens', atBats: 9, publishedAt: asOf, plays: 0, weekPlays: 0, average: null };
function page(items: unknown[]) {
  rpc.mockReturnValueOnce({ abortSignal: async () => ({ data: { asOf, items, nextCursor: null } }) });
}
const get = () => GET(new NextRequest(url, { headers: { 'sec-fetch-site': 'same-origin' } }));
beforeEach(() => {
  for (const flag of ['COMMUNITY_LINEUPS_ENABLED', 'CREATOR_AUTH_ENABLED', 'ACCOUNT_PROFILE_ENABLED',
    'CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED', 'CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED']) vi.stubEnv(flag, 'true');
  vi.stubEnv('CREATOR_AUTH_SITE_URL', site);
  vi.stubEnv('SUPABASE_URL', 'https://qa.supabase.co');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'test');
  user.mockResolvedValue({ data: { user: { id: accountId, email_confirmed_at: asOf, email: 'private@example.test' } } });
  from.mockReturnValue({ select: (fields: string) => fields === 'creator_key' && { eq } });
  eq.mockReturnValue({ abortSignal: () => ({ maybeSingle: profile }) });
  profile.mockResolvedValue({ data: { creator_key: creatorKey } });
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it('rejects unknown origins, selectors and disabled Community before Auth', async () => {
  expect((await GET(new NextRequest(url + '?creator=' + other))).status).toBe(404);
  expect((await GET(new NextRequest('https://wrong.example/api/account/public-lineups'))).status).toBe(404);
  for (const headers of [new Headers({ origin: 'https://wrong.example' }), new Headers({ 'sec-fetch-site': 'cross-site' })])
    expect((await GET(new NextRequest(url, { headers }))).status).toBe(403);
  vi.stubEnv('COMMUNITY_LINEUPS_ENABLED', 'false');
  expect((await get()).status).toBe(404);
  expect(user).not.toHaveBeenCalled();
});
it('separates guests and failed authentication and never reads their profiles', async () => {
  user.mockResolvedValueOnce({ data: { user: null } }).mockRejectedValueOnce(new Error('private'));
  const guest = await get();
  expect(guest.status).toBe(401);
  expect(guest.headers.get('cache-control')).toBe('private, no-store');
  const failure = await get();
  expect(failure.status).toBe(503);
  expect(await failure.text()).not.toContain('private');
  expect(from).not.toHaveBeenCalled();
});
it('never widens an absent or malformed profile to the entire directory', async () => {
  profile.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: { creator_key: null } })
    .mockResolvedValueOnce({ error: 'private', data: null });
  expect(await (await get()).json()).toEqual({ accountId, items: [], asOf: expect.any(String) });
  expect((await get()).status).toBe(503);
  expect((await get()).status).toBe(503);
  expect(rpc).not.toHaveBeenCalled();
});
it('uses only verified ownership and current public rows, even across renames and withdrawals', async () => {
  page([{ ...item, secret: 'private', owner_id: 'other' }]);
  const response = await get();
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.json()).toEqual({ accountId, asOf, items: [item] });
  expect(from).toHaveBeenCalledWith('account_profiles');
  expect(eq).toHaveBeenCalledWith('account_id', accountId);
  expect(rpc).toHaveBeenCalledWith('community_browse_v1', expect.objectContaining({ p_creator_key: creatorKey }));
  page([{ ...item, creator: 'Renamed' }]);
  expect((await (await get()).json()).items[0].creator).toBe('Renamed');
  page([]);
  expect(await (await get()).json()).toEqual({ accountId, asOf, items: [] });
  page([{ ...item, creatorKey: other }]);
  expect((await get()).status).toBe(503);
});
