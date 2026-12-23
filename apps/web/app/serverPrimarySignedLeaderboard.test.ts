import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';
vi.mock('server-only', () => ({}));
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(), auth: vi.fn(), db: vi.fn() }));
vi.mock('./serverSupabaseClient', () => ({ createServerSupabaseClient: mocks.db }));
vi.mock('./serverCreatorAccountAuth', async importOriginal => {
  const actual = await importOriginal<typeof import('./serverCreatorAccountAuth')>();
  return { ...actual, creatorAuthConfiguration: () => ({ origin: 'https://game.example', supabaseUrl: 'https://qa.supabase.co', key: 'test' }),
    creatorAuthClient: () => ({ client: {}, finish: (response: NextResponse) => response }),
    inspectCreatorAccountSession: mocks.auth };
});
import { handlePrimarySignedLeaderboard } from './serverPrimarySignedLeaderboard';
import { createPrimaryGameRequestCredentials } from './primaryGameRequestCredentials';

const secret = 'signed-leaderboard-test-secret-123456789';
const owner = '123e4567-e89b-42d3-a456-426614174099';
const id = 'primary-signed-123e4567-e89b-42d3-a456-426614174098';
const identity = { puzzleId: 'daily-2026-12-23-editorial-abcdef01', puzzleDate: '2026-12-23', puzzleNumber: 241, rulesetVersion: 'points-v4' };
const url = 'https://game.example/api/daily/leaderboard';
const credentials = createPrimaryGameRequestCredentials(secret);
const auth = 'sb-qa-auth-token=verified';
const browser = credentials.browser(null, url, true);
const browserCookie = browser.setCookie!.split(';')[0]!;
const row = { display_name: 'Anonymous', points: 20, rank_number: 1, total_entries: 1, is_own_entry: true, has_stored_name: false };
function request(cookie = '', method = 'GET', origin = 'https://game.example', expected = cookie.includes(auth) ? owner : 'guest') {
  return new Request(url, { method, headers: { cookie, origin, 'content-type': 'application/json', 'x-expected-account-id': expected } });
}
const named = { ...identity, action: 'signed_name', displayName: 'Yoni' };
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('DAILY_PROGRESSION_SECRET', secret);
  vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM', identity.puzzleDate);
  vi.stubEnv('DAILY_ANONYMOUS_LEADERBOARD_FROM', identity.puzzleDate);
  vi.stubEnv('DAILY_ANONYMOUS_LEADERBOARD_READ_ROLLBACK', 'false');
  mocks.db.mockReturnValue({ rpc: mocks.rpc, from: mocks.from });
  mocks.auth.mockResolvedValue({ kind: 'verified', id: owner });
  mocks.rpc.mockResolvedValue({ data: [{ ...row, is_own_entry: false }], error: null });
  mocks.eq.mockReturnValue({ eq: mocks.eq, maybeSingle: mocks.maybeSingle });
  mocks.from.mockReturnValue({ select: () => ({ eq: mocks.eq }) });
  mocks.maybeSingle.mockResolvedValue({ data: { submission_id: id }, error: null });
});
afterEach(() => vi.unstubAllEnvs());
describe('signed leaderboard scope', () => {
  it('reads public ranks without Auth or browser selectors', async () => {
    const response = await handlePrimarySignedLeaderboard(request(auth + '; ' + browserCookie), identity, 'public');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toMatchObject({ automaticEntries: true, ownEntry: null });
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledWith('daily_nine_primary_signed_leaderboard',
      expect.objectContaining({ p_account_id: null, p_browser_digest: null, p_puzzle_id: identity.puzzleId }));
  });
  it('uses the fresh account identity in preference to the browser, and denies account naming', async () => {
    mocks.rpc.mockResolvedValue({ data: [{ ...row, display_name: 'Captain', has_stored_name: true }], error: null });
    const response = await handlePrimarySignedLeaderboard(request(auth + '; ' + browserCookie), identity, 'own');
    expect(await response.json()).toMatchObject({ ownEntry: { displayName: 'Captain', hasStoredName: true } });
    expect(mocks.rpc).toHaveBeenCalledWith('daily_nine_primary_signed_leaderboard',
      expect.objectContaining({ p_account_id: owner, p_browser_digest: null }));
    expect((await handlePrimarySignedLeaderboard(request(auth + '; ' + browserCookie, 'POST'), named, 'name')).status).toBe(404);
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.auth).toHaveBeenCalledTimes(2);
  });
  it('allows only the verified guest winner to name an exact lineup, not a caller-selected ID', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [row], error: null })
      .mockResolvedValueOnce({ data: 'created', error: null })
      .mockResolvedValueOnce({ data: [{ ...row, display_name: 'Yoni', has_stored_name: true }], error: null });
    const response = await handlePrimarySignedLeaderboard(request(browserCookie, 'POST'), named, 'name');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ownEntry: { displayName: 'Yoni', hasStoredName: true } });
    expect(mocks.rpc).toHaveBeenCalledWith('name_primary_daily_signed_guest',
      { p_submission_id: id, p_browser_digest: browser.browserDigest, p_display_name: 'Yoni' });
    expect(mocks.eq).toHaveBeenCalledWith('puzzle_id', identity.puzzleId);
    expect(mocks.eq).toHaveBeenCalledWith('browser_digest', browser.browserDigest);
    expect(mocks.eq).toHaveBeenCalledWith('account_bound', false);
    expect(mocks.auth).not.toHaveBeenCalled();
    expect((await handlePrimarySignedLeaderboard(request(browserCookie, 'POST'), { ...named, submissionId: id }, 'name')).status).toBe(400);
    expect((await handlePrimarySignedLeaderboard(request('', 'POST'), named, 'name')).status).toBe(404);
    expect((await handlePrimarySignedLeaderboard(request(browserCookie, 'POST', 'https://foreign.example'), named, 'name')).status).toBe(403);
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });
  it('rejects stale guest and account tabs before any personal database read or write', async () => {
    expect((await handlePrimarySignedLeaderboard(request(auth + '; ' + browserCookie, 'GET', 'https://game.example', 'guest'), identity, 'own')).status).toBe(409);
    expect((await handlePrimarySignedLeaderboard(request(browserCookie, 'POST', 'https://game.example', owner), named, 'name')).status).toBe(409);
    expect((await handlePrimarySignedLeaderboard(request(auth, 'GET', 'https://game.example', '123e4567-e89b-42d3-a456-426614174088'), identity, 'own')).status).toBe(409);
    expect((await handlePrimarySignedLeaderboard(new Request(url), identity, 'own')).status).toBe(409);
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it('does not fall back to guest scope during an Auth outage or to legacy during rollback', async () => {
    mocks.auth.mockResolvedValue({ kind: 'unavailable' });
    expect((await handlePrimarySignedLeaderboard(request(auth + '; ' + browserCookie), identity, 'own')).status).toBe(503);
    expect(mocks.db).not.toHaveBeenCalled();
    vi.stubEnv('DAILY_ANONYMOUS_LEADERBOARD_READ_ROLLBACK', 'true');
    expect((await handlePrimarySignedLeaderboard(request(browserCookie), identity, 'own')).status).toBe(503);
    vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM', '');
    expect((await handlePrimarySignedLeaderboard(request(browserCookie), identity, 'own')).status).toBe(404);
    expect(mocks.db).not.toHaveBeenCalled();
  });
});
