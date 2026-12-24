import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
vi.mock('server-only', () => ({}));
const getUser = vi.hoisted(() => vi.fn());
vi.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth: { getUser } }) }));
import { GET } from './route';
beforeEach(() => {
  vi.stubEnv('CREATOR_AUTH_ENABLED', 'true');
  vi.stubEnv('CREATOR_AUTH_SITE_URL', 'https://game.example');
  vi.stubEnv('SUPABASE_URL', 'https://qa.supabase.co');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  getUser.mockReset();
});
it('returns only the stable verified account ID, never metadata or credentials', async () => {
  getUser.mockResolvedValue({ data: { user: { id: 'uuid', email: 'private@example.com', user_metadata: { admin: true }, email_confirmed_at: 'date' } }, error: null });
  const response = await GET(new NextRequest('https://game.example/api/account/session'));
  expect(await response.json()).toEqual({ accountId: 'uuid' });
  expect(response.headers.get('cache-control')).toBe('private, no-store');
});
it('returns no account for a revoked or expired session', async () => {
  getUser.mockResolvedValue({ data: { user: null }, error: { message: 'invalid' } });
  const response = await GET(new NextRequest('https://game.example/api/account/session'));
  expect(await response.json()).toEqual({ accountId: null });
});

it('returns only the verified account email in the explicit private identity view', async () => {
  getUser.mockResolvedValue({ data: { user: { id: 'uuid', email: 'private@example.com', user_metadata: { email: 'spoof@example.com' }, email_confirmed_at: 'date' } }, error: null });
  const response = await GET(new NextRequest('https://game.example/api/account/session?view=identity'));
  expect(await response.json()).toEqual({ accountId: 'uuid', email: 'private@example.com' });
  expect(response.headers.get('cache-control')).toBe('private, no-store');
});
it('denies foreign origins, owner selectors, duplicate views and unconfirmed identity', async () => {
  expect((await GET(new NextRequest('https://game.example/api/account/session?view=identity', { headers: { origin: 'https://evil.example' } }))).status).toBe(403);
  for (const query of ['view=identity&accountId=other', 'view=identity&view=identity', 'view=unknown']) {
    expect((await GET(new NextRequest('https://game.example/api/account/session?' + query))).status).toBe(400);
  }
  expect(getUser).not.toHaveBeenCalled();
  getUser.mockResolvedValue({ data: { user: { id: 'uuid', email: 'private@example.com' } }, error: null });
  expect(await (await GET(new NextRequest('https://game.example/api/account/session?view=identity'))).json()).toEqual({ accountId: null, email: null });
  getUser.mockRejectedValueOnce(new Error('offline'));
  expect((await GET(new NextRequest('https://game.example/api/account/session?view=identity'))).status).toBe(503);
});
