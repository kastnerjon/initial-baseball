import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { POST } from './admin/daily/community/remove/route';
import CommunityAdminPage from './admin/daily/community/page';
import { communityAdmin } from './serverCommunityAdmin';

const { rpc, requestHeaders } = vi.hoisted(() => ({ rpc: vi.fn(), requestHeaders: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('./serverSupabaseClient', () => ({ createServerSupabaseClient: () => ({ rpc }) }));
vi.mock('next/headers', () => ({ headers: requestHeaders }));
vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('not found'); },
  redirect: (url: string) => { throw new Error(url); },
}));

const password = 'sample-admin-test-password-at-least-32-characters';
const authorization = 'Basic ' + Buffer.from('owner:' + password).toString('base64');
const origin = 'https://example.test';
const puzzle = 'custom-lineup-v2-629e3661-2b75-4fba-9c67-d068565efae4';
const form = 'puzzle=' + puzzle + '&revision=2';
const respond = (data: unknown) => rpc.mockReturnValueOnce({ abortSignal: async () => ({ data }) });
const post = (body = form, headers: Record<string, string> = {}) => POST(new Request(
  origin + '/admin/daily/community/remove', { method: 'POST', body,
    headers: { authorization, origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/x-www-form-urlencoded', ...headers } },
));
beforeEach(() => {
  vi.stubEnv('DAILY_ADMIN_USERNAME', 'owner');
  vi.stubEnv('DAILY_ADMIN_PASSWORD', password);
  for (const flag of ['COMMUNITY_LINEUPS_ENABLED', 'CREATOR_AUTH_ENABLED', 'ACCOUNT_PROFILE_ENABLED',
    'CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED', 'CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED']) vi.stubEnv(flag, 'true');
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it('only renders the private list and confirmation for first-party admins', async () => {
  const render = () => CommunityAdminPage({ searchParams: Promise.resolve({}) });
  requestHeaders.mockResolvedValueOnce(new Headers({ authorization, 'sec-fetch-site': 'same-site' }));
  await expect(render()).rejects.toThrow('not found');
  requestHeaders.mockResolvedValueOnce(new Headers({ 'sec-fetch-site': 'none' }));
  await expect(render()).rejects.toThrow('/admin/auth');
  expect(rpc).not.toHaveBeenCalled();
  requestHeaders.mockResolvedValueOnce(new Headers({ authorization, 'sec-fetch-site': 'same-origin' }));
  respond([{ puzzle_id: puzzle, title: 'Mets', byline: 'Creator', revision: 2, reports: 1, extra: 'private' }]);
  const html = renderToStaticMarkup(await render());
  expect(rpc).toHaveBeenCalledWith('admin_community_list_v1');
  expect(html).toContain('1 report');
  expect(html).toContain('Confirm removal');
  expect(html).toContain('name="revision" value="2"');
  expect(html).not.toContain('private');
});

it('denies foreign forms, missing origin, invalid credentials and disabled Community', async () => {
  expect((await post(form, { origin: '' })).status).toBe(403);
  expect((await post(form, { origin: 'https://other.test' })).status).toBe(403);
  expect((await post(form, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  expect((await post(form, { authorization: '' })).status).toBe(401);
  vi.stubEnv('COMMUNITY_LINEUPS_ENABLED', 'false');
  expect(() => communityAdmin(authorization)).toThrow();
  expect((await post()).status).toBe(503);
  expect(rpc).not.toHaveBeenCalled();
});

it('rejects malformed, duplicate and oversized fields before persistence', async () => {
  for (const body of [form + '&revision=3', form + '&action=approve', form + '.1', form + '0'.repeat(520),
    'puzzle=bad&revision=2', form.replace('revision=2', 'revision=0')])
    expect((await post(body)).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
});

it('sends only the exact listing revision and distinguishes stale or unavailable responses', async () => {
  respond(true);
  const response = await post();
  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe('/admin/daily/community?result=removed');
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(rpc).toHaveBeenCalledWith('admin_community_hide_v1', { p_puzzle: puzzle, p_revision: 2 });
  respond(false);
  expect((await post()).headers.get('location')).toBe('/admin/daily/community?result=stale');
  respond(null);
  expect((await post()).status).toBe(503);
});
