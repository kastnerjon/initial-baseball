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
vi.mock('../../../serverAccountProfile', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../serverAccountProfile')>();
  return { ...actual, readAccountProfile: vi.fn(), saveAccountProfile: vi.fn() };
});
import { GET, POST } from './route';
import { inspectCreatorAccountSession } from '../../../serverCreatorAccountAuth';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
import { readAccountProfile, saveAccountProfile } from '../../../serverAccountProfile';

const origin = 'https://game.example';
const owner = '123e4567-e89b-42d3-a456-426614174099';
const other = '123e4567-e89b-42d3-a456-426614174098';
const payload = { alias: ' Captain ', showAnonymous: false };
const saved = { alias: 'Captain', showAnonymous: false };
function request(write = false, body: unknown = payload, scope = owner, host = origin, requestOrigin = origin) {
  return new NextRequest(host + '/api/account/profile', {
    method: write ? 'POST' : 'GET',
    headers: { 'x-expected-account-id': scope, origin: requestOrigin, 'content-type': 'application/json' },
    ...(write ? { body: JSON.stringify(body) } : {}),
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('ACCOUNT_PROFILE_ENABLED', 'true');
  vi.stubEnv('CREATOR_AUTH_ENABLED', 'true');
  vi.stubEnv('CREATOR_AUTH_SITE_URL', origin);
  vi.stubEnv('SUPABASE_URL', 'https://qa.supabase.co');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.mocked(inspectCreatorAccountSession).mockReset().mockResolvedValue({ kind: 'verified', id: owner });
  vi.mocked(readAccountProfile).mockReset().mockResolvedValue(saved);
  vi.mocked(saveAccountProfile).mockReset().mockResolvedValue(saved);
});
afterEach(() => vi.unstubAllEnvs());

it('fails closed before touching the database on disabled flag, wrong host, foreign origin or stale account', async () => {
  vi.stubEnv('ACCOUNT_PROFILE_ENABLED', 'false');
  expect((await GET(request())).status).toBe(404);
  vi.stubEnv('ACCOUNT_PROFILE_ENABLED', 'true');
  expect((await POST(request(true, payload, owner, 'https://other.example'))).status).toBe(404);
  expect((await POST(request(true, payload, owner, origin, 'https://other.example'))).status).toBe(403);
  expect((await GET(request(false, payload, owner, origin, 'https://other.example'))).status).toBe(403);
  expect((await GET(request(false, payload, other))).status).toBe(409);
  expect((await POST(request(true, payload, other))).status).toBe(409);
  expect((await GET(new NextRequest(origin + '/api/account/profile'))).status).toBe(409);
  expect(createServerSupabaseClient).not.toHaveBeenCalled();
});

it('distinguishes guests from auth outages and does not write either', async () => {
  vi.mocked(inspectCreatorAccountSession).mockResolvedValueOnce({ kind: 'guest' });
  expect((await POST(request(true))).status).toBe(401);
  vi.mocked(inspectCreatorAccountSession).mockResolvedValueOnce({ kind: 'unavailable' });
  expect((await POST(request(true))).status).toBe(503);
  expect(createServerSupabaseClient).not.toHaveBeenCalled();
});

it('rejects query identity, spoofed bodies, oversize bodies and non-JSON writes', async () => {
  expect((await GET(new NextRequest(origin + '/api/account/profile?accountId=' + other))).status).toBe(404);
  expect((await POST(request(true, { ...payload, accountId: other }))).status).toBe(400);
  expect((await POST(request(true, { alias: 'x'.repeat(2000), showAnonymous: false }))).status).toBe(400);
  expect((await POST(new NextRequest(origin + '/api/account/profile', {
    method: 'POST', headers: { origin, 'x-expected-account-id': owner }, body: 'alias=foo',
  }))).status).toBe(400);
  expect(createServerSupabaseClient).not.toHaveBeenCalled();
});

it('selects only the verified session owner, normalizes saves and returns no private identity', async () => {
  const response = await POST(request(true));
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.json()).toEqual(saved);
  expect(saveAccountProfile).toHaveBeenCalledWith(expect.anything(), owner, saved);
  expect(await (await GET(request())).json()).toEqual(saved);
  expect(readAccountProfile).toHaveBeenCalledWith(expect.anything(), owner);
  vi.mocked(saveAccountProfile).mockRejectedValueOnce(new Error('PRIVATE SQL'));
  expect(await (await POST(request(true))).json()).toEqual({ error: 'profile_unavailable' });
});

it('rejects new anonymous or missing names without rewriting legacy readable preferences', async () => {
  for (const body of [{ alias: null, showAnonymous: false }, { alias: '   ', showAnonymous: false },
    { alias: 'Captain', showAnonymous: true }, { alias: 'Anonymous', showAnonymous: false }]) {
    expect((await POST(request(true, body))).status).toBe(400);
  }
  expect(saveAccountProfile).not.toHaveBeenCalled();
  vi.mocked(readAccountProfile).mockResolvedValueOnce({ alias: null, showAnonymous: true });
  expect(await (await GET(request())).json()).toEqual({ alias: null, showAnonymous: true });
});
