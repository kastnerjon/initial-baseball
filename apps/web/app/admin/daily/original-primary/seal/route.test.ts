import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('../../../../serverSupabaseClient', () => ({
  createServerSupabaseClient: vi.fn(() => ({ rpc: vi.fn() })),
}));
vi.mock('../../../../serverOriginalPrimarySealing', () => {
  class OriginalPrimarySealError extends Error {
    constructor(readonly kind: 'invalid' | 'conflict' | 'unavailable') { super('private clue'); }
  }
  return { OriginalPrimarySealError, previewOriginalPrimarySeal: vi.fn(), sealApprovedOriginalPrimary: vi.fn() };
});
import { POST } from './route';
import { createServerSupabaseClient } from '../../../../serverSupabaseClient';
import { OriginalPrimarySealError, previewOriginalPrimarySeal, sealApprovedOriginalPrimary } from '../../../../serverOriginalPrimarySealing';

const url = 'https://initial.test/admin/daily/original-primary/seal';
const username = 'editor';
const password = 'a-secure-admin-password-with-32-chars';
const approved = {
  puzzleDate: '2026-12-06', puzzleId: 'daily-2026-12-06-editorial-12345678',
  expectedRevision: 1, digest: 'a'.repeat(64),
};
const preview = { action: 'preview', puzzleDate: approved.puzzleDate };
const seal = { action: 'seal', ...approved };
function request(body: unknown = seal, headers: Record<string, string> = {}, target = url) {
  return new Request(target, { method: 'POST', headers: {
    origin: new URL(target).origin, 'content-type': 'application/json',
    authorization: 'Basic ' + Buffer.from(username + ':' + password).toString('base64'), ...headers,
  }, body: JSON.stringify(body) });
}
beforeEach(() => {
  vi.stubEnv('ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED', 'true');
  vi.stubEnv('ORIGINAL_PRIMARY_EDITOR_SEAL_ENABLED', 'true');
  vi.stubEnv('DAILY_ADMIN_USERNAME', username);
  vi.stubEnv('DAILY_ADMIN_PASSWORD', password);
  vi.mocked(previewOriginalPrimarySeal).mockResolvedValue(approved);
  vi.mocked(sealApprovedOriginalPrimary).mockResolvedValue({ status: 'created', puzzleId: approved.puzzleId });
});
afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });

describe('original primary private seal route', () => {
  it('requires both exact-true rollout gates before creating a database client', async () => {
    vi.stubEnv('ORIGINAL_PRIMARY_EDITOR_SEAL_ENABLED', 'TRUE');
    expect((await POST(request())).status).toBe(404);
    vi.stubEnv('ORIGINAL_PRIMARY_EDITOR_SEAL_ENABLED', 'true');
    vi.stubEnv('ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED', '');
    expect((await POST(request())).status).toBe(404);
    expect(createServerSupabaseClient).not.toHaveBeenCalled();
  });
  it('rejects cross-origin, cross-site and unauthorized requests', async () => {
    expect((await POST(request(seal, { origin: 'https://evil.test' }))).status).toBe(403);
    expect((await POST(request(seal, { 'sec-fetch-site': 'cross-site' }))).status).toBe(403);
    expect((await POST(request(seal, { authorization: 'Bearer visitor' }))).status).toBe(401);
    expect(createServerSupabaseClient).not.toHaveBeenCalled();
  });
  it('rejects extra fields, query parameters, large bodies and missing approval', async () => {
    expect((await POST(request({ ...seal, actorId: 'other' }))).status).toBe(400);
    expect((await POST(request(seal, {}, url + '?verbose=1'))).status).toBe(415);
    expect((await POST(request({ ...seal, padding: 'x'.repeat(2500) }))).status).toBe(413);
    expect((await POST(request({ action: 'seal', puzzleDate: approved.puzzleDate }))).status).toBe(400);
    expect(createServerSupabaseClient).not.toHaveBeenCalled();
  });
  it('previews without sealing and confirms only the authenticated actor and approved tuple', async () => {
    const reviewed = await POST(request(preview));
    expect(await reviewed.json()).toEqual(approved);
    expect(reviewed.headers.get('cache-control')).toBe('private, no-store');
    expect(sealApprovedOriginalPrimary).not.toHaveBeenCalled();
    const result = await POST(request(seal));
    expect(result.status).toBe(201);
    expect(await result.json()).toEqual({ status: 'created', puzzleId: approved.puzzleId });
    expect(sealApprovedOriginalPrimary).toHaveBeenCalledWith(expect.anything(), approved, username);
  });
  it('sanitizes failures and uses 200 on verified existing receipt', async () => {
    vi.mocked(sealApprovedOriginalPrimary).mockRejectedValueOnce(new OriginalPrimarySealError('conflict'));
    const denied = await POST(request());
    expect(denied.status).toBe(409);
    expect(await denied.json()).toEqual({ error: 'editorial_conflict' });
    vi.mocked(sealApprovedOriginalPrimary).mockResolvedValueOnce({ status: 'existing', puzzleId: approved.puzzleId });
    expect((await POST(request())).status).toBe(200);
  });
});
