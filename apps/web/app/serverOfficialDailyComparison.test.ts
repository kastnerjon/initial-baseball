import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createOfficialDailyAttemptBrowserCredential } from './customNineAttemptBrowserCredential';

vi.mock('server-only', () => ({}));
const mocks = vi.hoisted(() => ({
  title: vi.fn(), edition: vi.fn(), store: vi.fn(), insertOrRead: vi.fn(), rpc: vi.fn(),
  visible: vi.fn(),
}));
vi.mock('./serverSupabaseClient', () => ({
  createServerSupabaseClient: () => ({ rpc: mocks.rpc }),
  ServerSupabaseConfigurationError: class extends Error {},
}));
vi.mock('./serverOfficialDailyEditionCatalog', () => ({
  readReleasedOfficialDailyTitle: mocks.title, readReleasedOfficialDailyEdition: mocks.edition,
}));
vi.mock('./supabaseOfficialDailyAttemptReservationStore', () => ({ createSupabaseOfficialDailyAttemptReservationStore: mocks.store }));
vi.mock('./serverOfficialDailyEditionChoice', () => ({ isOfficialDailyCompetitiveRequestEnabled: mocks.visible }));
vi.mock('./officialDailyCompetitiveSigningKeys', () => ({
  readOfficialDailyCompetitiveSigningKeys: () => ({ active: 'synthetic-test-secret-12345678901234567890', legacy: [] }),
}));
vi.mock('./getPacificDailyDateString', () => ({ getPacificDailyDateString: () => '2026-12-04' }));

import { GET } from './api/daily/editions/[puzzleId]/comparison/[kind]/route';

const A = 'daily-ed-v1-12345678-1234-4234-8234-123456789012';
const B = 'daily-ed-v1-12345678-1234-4234-8234-123456789013';
const attemptA = '12345678-1234-4234-8234-123456789014';
const attemptB = '12345678-1234-4234-8234-123456789015';
const secret = 'synthetic-test-secret-12345678901234567890';
const credential = createOfficialDailyAttemptBrowserCredential(secret);
const cookie = (id: string) => credential.issue(id, 'https://example.test').setCookie.split(';')[0]!;
function read(id: string, kind: string, header: string, query = 'date=2026-12-04&ruleset=points-v4') {
  return GET(new Request('https://example.test/api/daily/editions/' + id + '/comparison/' + kind + '?' + query,
    { headers: { cookie: header } }), { params: Promise.resolve({ puzzleId: id, kind }) });
}

describe('official Daily comparison authority', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.visible.mockReturnValue(true);
    mocks.title.mockResolvedValue('Edition');
    mocks.store.mockReturnValue({ insertOrRead: mocks.insertOrRead });
    mocks.insertOrRead.mockImplementation(async candidate => ({
      ...candidate, attemptId: candidate.puzzleId === A ? attemptA : attemptB,
    }));
    mocks.rpc.mockResolvedValue({ data: [], error: null });
  });

  it('requires stored ranked eligibility before reading results after cutover', async () => {
    vi.stubEnv('OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED', 'true');
    try {
      mocks.edition.mockResolvedValueOnce({ competitionMode: 'legacy-practice' });
      expect((await read(A, 'completed', cookie(A))).status).not.toBe(200);
      expect(mocks.store).not.toHaveBeenCalled();
      mocks.edition.mockResolvedValueOnce({ competitionMode: 'ranked' });
      expect((await read(A, 'completed', cookie(A))).status).toBe(200);
      expect(mocks.title).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('uses exact same-date sibling cohorts and the correct self-exclusion namespace', async () => {
    for (const [id, attempt] of [[A, attemptA], [B, attemptB]] as const) {
      const header = cookie(id);
      for (const kind of ['at-bat', 'completed']) {
        const response = await read(id, kind, header, 'date=2026-12-04&ruleset=points-v4' + (kind === 'at-bat' ? '&pitch=1' : ''));
        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        const payload = await response.json();
        expect(payload.comparison.puzzleId).toBe(id);
        expect(JSON.stringify(payload)).not.toContain(attempt);
        expect(mocks.store).toHaveBeenLastCalledWith(expect.anything(), 'existing');
        expect(mocks.rpc).toHaveBeenLastCalledWith(expect.stringContaining(kind === 'at-bat' ? 'at_bat' : 'completed'),
          expect.objectContaining({
            p_puzzle_id: id, p_puzzle_date: '2026-12-04', p_ruleset_version: 'points-v4',
            p_excluded_result_id: kind === 'at-bat' ? attempt : 'official-' + id + '-' + attempt,
          }));
      }
    }
  });

  it('rejects absent, wrong-edition and tampered cookies before database access', async () => {
    for (const header of ['', cookie(B), cookie(A) + 'x']) {
      expect((await read(A, 'completed', header)).status).toBe(404);
    }
    expect(mocks.title).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('rejects client exclusion, invalid ruleset, future date and duplicate parameters', async () => {
    for (const query of [
      'date=2026-12-04&ruleset=points-v4&excludeResultId=' + attemptB,
      'date=2026-12-04&ruleset=points-v3',
      'date=2026-12-05&ruleset=points-v4',
      'date=2026-12-04&date=2026-12-03&ruleset=points-v4',
    ]) expect((await read(A, 'completed', cookie(A), query)).status).not.toBe(200);
    expect(mocks.title).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('fails closed for unreleased publication and missing or mismatched attempts', async () => {
    mocks.title.mockResolvedValueOnce(null);
    expect((await read(A, 'completed', cookie(A))).status).not.toBe(200);
    expect(mocks.store).not.toHaveBeenCalled();
    mocks.insertOrRead.mockRejectedValueOnce(new Error('missing attempt'));
    expect((await read(A, 'completed', cookie(A))).status).not.toBe(200);
    mocks.insertOrRead.mockImplementationOnce(async candidate => ({ ...candidate, puzzleId: B, attemptId: attemptB }));
    expect((await read(A, 'completed', cookie(A))).status).not.toBe(200);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('honors the competitive visibility gate', async () => {
    mocks.visible.mockReturnValue(false);
    expect((await read(A, 'completed', cookie(A))).status).toBe(404);
    expect(mocks.title).not.toHaveBeenCalled();
  });
});
