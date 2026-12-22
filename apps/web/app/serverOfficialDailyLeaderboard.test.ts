import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDailyPuzzleNumber } from '@initial-baseball/daily';
import { createOfficialDailyAttemptBrowserCredential } from './customNineAttemptBrowserCredential';

vi.mock('server-only', () => ({}));
const mocks = vi.hoisted(() => ({
  title: vi.fn(), edition: vi.fn(), store: vi.fn(), reserve: vi.fn(), visible: vi.fn(),
  find: vi.fn(), insert: vi.fn(), read: vi.fn(),
}));
vi.mock('./serverSupabaseClient', () => ({ createServerSupabaseClient: () => ({}) }));
vi.mock('./serverOfficialDailyEditionCatalog', () => ({
  readReleasedOfficialDailyTitle: mocks.title, readReleasedOfficialDailyEdition: mocks.edition,
}));
vi.mock('./supabaseOfficialDailyAttemptReservationStore', () => ({ createSupabaseOfficialDailyAttemptReservationStore: mocks.store }));
vi.mock('./serverOfficialDailyEditionChoice', () => ({ isOfficialDailyCompetitiveRequestEnabled: mocks.visible }));
vi.mock('./officialDailyCompetitiveSigningKeys', () => ({
  readOfficialDailyCompetitiveSigningKeys: () => ({
    active: 'synthetic-test-secret-12345678901234567890', legacy: ['synthetic-legacy-secret-12345678901234567890'],
  }),
}));
vi.mock('./getPacificDailyDateString', () => ({ getPacificDailyDateString: () => '2026-12-04' }));
vi.mock('./supabaseDailyNineLeaderboardRepository', () => ({
  createSupabaseDailyNineLeaderboardRepository: () => ({ findCompletion: mocks.find, insertName: mocks.insert, read: mocks.read }),
}));
import { GET, POST } from './api/daily/editions/[puzzleId]/leaderboard/route';

const A = 'daily-ed-v1-12345678-1234-4234-8234-123456789012';
const B = 'daily-ed-v1-12345678-1234-4234-8234-123456789013';
const attemptA = '12345678-1234-4234-8234-123456789014';
const attemptB = '12345678-1234-4234-8234-123456789015';
const DATE = '2026-12-04';
const origin = 'https://example.test';
const credential = createOfficialDailyAttemptBrowserCredential('synthetic-test-secret-12345678901234567890');
const cookie = (id: string) => credential.issue(id, origin).setCookie.split(';')[0]!;
const identity = (id: string) => ({ puzzleId: id, puzzleDate: DATE, puzzleNumber: getDailyPuzzleNumber(DATE), rulesetVersion: 'points-v4' });
const submissionId = (id: string) => 'official-' + id + '-' + (id === A ? attemptA : attemptB);
const completion = (id: string) => ({ ...identity(id), submissionId: submissionId(id) });
const url = (id: string) => origin + '/api/daily/editions/' + id + '/leaderboard';
const ctx = (id: string) => ({ params: Promise.resolve({ puzzleId: id }) });
const body = { date: DATE, ruleset: 'points-v4', displayName: '  Player  ' };
function read(id: string, header: string, query = 'date=' + DATE + '&ruleset=points-v4') {
  return GET(new Request(url(id) + '?' + query, { headers: { cookie: header } }), ctx(id));
}
function name(id: string, header: string, payload: unknown = body, from = origin) {
  return POST(new Request(url(id), { method: 'POST', headers: {
    cookie: header, origin: from, 'content-type': 'application/json',
  }, body: JSON.stringify(payload) }), ctx(id));
}
describe('official Daily leaderboard exact-edition authority', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.visible.mockReturnValue(true);
    mocks.title.mockResolvedValue('Edition');
    mocks.store.mockReturnValue({ insertOrRead: mocks.reserve });
    mocks.reserve.mockImplementation(async candidate => ({
      ...candidate, attemptId: candidate.puzzleId === A ? attemptA : attemptB,
    }));
    mocks.find.mockResolvedValue(null);
    mocks.insert.mockResolvedValue('created');
    mocks.read.mockResolvedValue([]);
  });

  it('requires stored ranked eligibility before reading results after cutover', async () => {
    vi.stubEnv('OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED', 'true');
    try {
      mocks.edition.mockResolvedValueOnce({ competitionMode: 'legacy-practice' });
      expect((await read(A, cookie(A))).status).not.toBe(200);
      expect(mocks.store).not.toHaveBeenCalled();
      mocks.edition.mockResolvedValueOnce({ competitionMode: 'ranked' });
      expect((await read(A, cookie(A))).status).toBe(200);
      expect(mocks.title).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('shows active players only their exact cohort and cannot name an unfinished attempt', async () => {
    const header = cookie(A);
    const response = await read(A, header);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(mocks.read).toHaveBeenLastCalledWith(identity(A), null);
    expect(mocks.store).toHaveBeenLastCalledWith(expect.anything(), 'existing');
    expect((await name(A, header)).status).toBe(404);
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('derives immutable completed IDs for same-date sibling editions and hides them from payloads', async () => {
    for (const id of [A, B]) {
      mocks.find.mockResolvedValue(completion(id));
      mocks.read.mockResolvedValue([{ displayName: 'Player', points: 18, rank: 1, totalEntries: 1, isOwnEntry: true }]);
      const header = cookie(id);
      const response = await name(id, header);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      const result = await response.json();
      expect(result).toEqual({ totalEntries: 1, leaders: [{ displayName: 'Player', points: 18, rank: 1 }],
        ownEntry: { displayName: 'Player', points: 18, rank: 1 } });
      expect(JSON.stringify(result)).not.toContain(submissionId(id));
      expect(mocks.insert).toHaveBeenLastCalledWith(submissionId(id), 'Player');
      expect(mocks.read).toHaveBeenLastCalledWith(identity(id), submissionId(id));
      expect((await read(id, header)).status).toBe(200);
      expect(mocks.find).toHaveBeenLastCalledWith(submissionId(id));
    }
  });

  it('requires an eligible automatic entry before naming, even for a stored completion', async () => {
    vi.stubEnv('DAILY_ANONYMOUS_LEADERBOARD_FROM', DATE);
    try {
      mocks.find.mockResolvedValue(completion(A));
      expect((await name(A, cookie(A))).status).toBe(404);
      expect(mocks.insert).not.toHaveBeenCalled();
      const row = { displayName: 'Anonymous', points: 18, rank: 1, totalEntries: 1, isOwnEntry: true, hasStoredName: false };
      mocks.read.mockResolvedValueOnce([row]).mockResolvedValueOnce([{ ...row, displayName: 'Player', hasStoredName: true }]);
      const response = await name(A, cookie(A));
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ automaticEntries: true, ownEntry: { displayName: 'Player', hasStoredName: true } });
    } finally { vi.unstubAllEnvs(); }
  });

  it('pauses new names for cutover dates during read rollback, including signed editions', async () => {
    vi.stubEnv('DAILY_ANONYMOUS_LEADERBOARD_FROM', DATE);
    vi.stubEnv('DAILY_ANONYMOUS_LEADERBOARD_READ_ROLLBACK', 'true');
    try {
      mocks.find.mockResolvedValue(completion(A));
      const response = await read(A, cookie(A));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ totalEntries: 0, leaders: [], ownEntry: null, namingPaused: true });
      expect((await name(A, cookie(A))).status).toBe(404);
      expect(mocks.insert).not.toHaveBeenCalled();
    } finally { vi.unstubAllEnvs(); }
  });

  it('supports a retained signing key and idempotent naming; refuses conflicting replacement', async () => {
    const legacy = createOfficialDailyAttemptBrowserCredential('synthetic-legacy-secret-12345678901234567890');
    const header = legacy.issue(A, origin).setCookie.split(';')[0]!;
    mocks.find.mockResolvedValue(completion(A));
    mocks.insert.mockResolvedValueOnce('existing').mockResolvedValueOnce('conflict');
    expect((await name(A, header)).status).toBe(200);
    expect((await name(A, header)).status).toBe(409);
  });

  it('rejects missing, wrong-edition, duplicate and tampered credentials before provider access', async () => {
    const valid = cookie(A);
    for (const header of ['', cookie(B), valid + 'x', valid + '; ' + valid]) {
      expect((await read(A, header)).status).toBe(404);
      expect((await name(A, header)).status).toBe(404);
    }
    expect(mocks.title).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('rejects wrong Origin, caller-selected score or ID, extra query, and future date', async () => {
    const header = cookie(A);
    expect((await name(A, header, body, 'https://other.test')).status).toBe(403);
    for (const payload of [{ ...body, submissionId: submissionId(B) }, { ...body, score: 36 }, { ...body, date: '2026-12-05' }, { ...body, ruleset: 'points-v3' }]) {
      expect((await name(A, header, payload)).status).not.toBe(200);
    }
    expect((await read(A, header, 'date=' + DATE + '&ruleset=points-v4&submissionId=x')).status).toBe(400);
    expect(mocks.title).not.toHaveBeenCalled();
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('fails closed on unreleased edition, missing reservation, mismatched completion, or disabled gate', async () => {
    const header = cookie(A);
    mocks.title.mockResolvedValueOnce(null);
    expect((await name(A, header)).status).toBe(404);
    mocks.reserve.mockRejectedValueOnce(new Error('missing attempt'));
    expect((await name(A, header)).status).toBe(503);
    mocks.find.mockResolvedValue(completion(B));
    expect((await name(A, header)).status).toBe(404);
    expect((await read(A, header)).status).toBe(404);
    mocks.visible.mockReturnValue(false);
    expect((await read(A, header)).status).toBe(404);
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.read).not.toHaveBeenCalled();
  });
});
