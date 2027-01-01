import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getDailyPuzzleNumber } from '@initial-baseball/daily';
import * as primary from '../../../serverAuthoritativeOriginalPrimary';
import { GET } from './route';

vi.mock('server-only', () => ({}));
const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('../../../serverSupabaseClient', () => ({ createServerSupabaseClient: () => db }));
const date = '2027-01-04';
const puzzleNumber = getDailyPuzzleNumber(date);
const main = { puzzleDate: date, puzzleNumber, puzzleId: 'daily-' + date + '-editorial-12345678' };
const named = (n: number) => ({
  puzzle_id: 'daily-ed-v1-907f33db-c38f-43c3-8e6b-' + String(n).padStart(12, '0'),
  puzzle_date: date, puzzle_number: puzzleNumber, edition_key: 'edition-' + n, edition_number: n,
  title: 'Edition ' + n, schema_version: 1, ruleset_version: 'points-v4', competition_mode: 'ranked',
});
const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(),
  gt: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), abortSignal: vi.fn().mockReturnThis(), limit: vi.fn() };
const request = (search = '') => GET(new Request('https://test.example/api/daily/today' + search));
const ok = (data: unknown) => ({ abortSignal: async () => ({ data, error: null }) });
beforeEach(() => {
  vi.useFakeTimers().setSystemTime(new Date(date + 'T08:00:00Z'));
  for (const key of ['OFFICIAL_DAILY_EDITION_CHOICE_ENABLED', 'OFFICIAL_DAILY_EDITION_ARCHIVE_ENABLED',
    'OFFICIAL_DAILY_EDITION_PRACTICE_UI_ENABLED', 'OFFICIAL_DAILY_EDITION_HTTP_ENABLED',
    'OFFICIAL_DAILY_EDITION_PRIVATE_RUNTIME_ENABLED', 'OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED',
    'OFFICIAL_DAILY_COMPETITIVE_UI_QA', 'OFFICIAL_DAILY_EDITION_COMPETITIVE_HTTP_ENABLED',
    'COMMUNITY_LINEUPS_ENABLED', 'ACCOUNT_PROFILE_ENABLED', 'CREATOR_AUTH_ENABLED',
    'CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED', 'CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED',
    'ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED']) vi.stubEnv(key, 'true');
  vi.stubEnv('VERCEL_ENV', 'preview');
  vi.stubEnv('ORIGINAL_PRIMARY_RELEASE_MODE', 'prepared');
  vi.stubEnv('ORIGINAL_PRIMARY_REQUIRED_FROM', date);
  vi.stubEnv('DAILY_NINE_COMPARISON_READS_DISABLED', 'false');
  db.from.mockReturnValue(query);
  db.rpc.mockReturnValue(ok({ editorial: null, receipt: null, observed_at: date + 'T08:00:00Z',
    required_from: date, prepared_from: date }));
  query.limit.mockResolvedValue({ data: [], error: null });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.clearAllMocks(); });

it('returns only released display metadata in publication order with one ranked aggregate read', async () => {
  const read = vi.spyOn(primary, 'readCurrentFrozenPrimaryIdentity').mockResolvedValue({ ...main, hidden: 'private' } as typeof main);
  query.limit.mockResolvedValue({ data: [named(2), { ...named(3), competition_mode: 'legacy-practice' }], error: null });
  const keys = [main.puzzleId, named(2).puzzle_id].map(id => ({ id, day: date, number: puzzleNumber }));
  db.rpc.mockReturnValue(ok(keys.map(key => ({ ...key, buckets: [{ points: 12, result_count: 1 }] }))));
  const response = await request();
  read.mockRestore();
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.json()).toEqual({ date, rows: [
    { ...main, title: 'All Eras', kind: 'primary', difficulty: 'Medium' },
    { ...main, puzzleId: named(2).puzzle_id, title: 'Edition 2', kind: 'ranked', difficulty: 'Medium' },
    { ...main, puzzleId: named(3).puzzle_id, title: 'Edition 3', kind: 'practice', difficulty: 'Unrated' },
  ] });
  expect(db.rpc).toHaveBeenCalledTimes(1);
  expect(db.rpc).toHaveBeenCalledWith('discover_official_buckets_v1', { p_keys: keys });
});

it('allows a confirmed empty day, no placeholder primary or unavailable ranked rows', async () => {
  vi.stubEnv('OFFICIAL_DAILY_COMPETITIVE_UI_QA', 'false');
  query.limit.mockResolvedValue({ data: [named(2)], error: null });
  expect(await (await request()).json()).toEqual({ date, rows: [] });
  expect(db.rpc).toHaveBeenCalledTimes(1);
  expect(db.rpc).toHaveBeenCalledWith('read_authoritative_original_primary', { p_date: date });
});

it('reads beyond page one even without primary or aggregates, rejects truncated days', async () => {
  const data = Array.from({ length: 31 }, (_, i) => named(i + 2));
  query.limit.mockResolvedValueOnce({ data, error: null }).mockResolvedValueOnce({ data: data.slice(-1), error: null });
  const { rows } = await (await request()).json();
  expect(rows).toHaveLength(31);
  expect(rows[30]).toMatchObject({ title: 'Edition 32', difficulty: 'Unrated' });
  expect(query.gt).toHaveBeenCalledWith('edition_number', 31);
  let n = 2;
  query.limit.mockImplementation(() => ({ data: data.map(() => named(n++)), error: null }));
  expect((await request()).status).toBe(503);
});

it('rejects arbitrary dates and checks compact gates before provider access', async () => {
  expect((await request('?date=2027-01-05')).status).toBe(400);
  vi.stubEnv('OFFICIAL_DAILY_EDITION_CHOICE_ENABLED', 'false');
  expect((await request()).status).toBe(404);
  expect(db.from).not.toHaveBeenCalled();
  expect(db.rpc).not.toHaveBeenCalled();
});

it('does not mistake a pending first-play release for an empty day or attempt issuance', async () => {
  vi.stubEnv('ORIGINAL_PRIMARY_RELEASE_MODE', 'release');
  db.rpc.mockReturnValueOnce(ok({ editorial: null, receipt: null, observed_at: date + 'T08:00:00Z',
    required_from: date, prepared_from: null }));
  expect((await request()).status).toBe(503);
  expect(db.rpc).toHaveBeenCalledTimes(1);
  expect(db.rpc).toHaveBeenCalledWith('read_authoritative_original_primary', { p_date: date });
});

it('fails closed on unverifiable primary, cross-date data and requests crossing midnight', async () => {
  db.rpc.mockReturnValueOnce(ok({ editorial: 'private' }));
  expect((await request()).status).toBe(503);
  query.limit.mockResolvedValueOnce({ data: [{ ...named(2), puzzle_date: '2027-01-05' }], error: null });
  expect((await request()).status).toBe(503);
  const pending = request();
  vi.setSystemTime(new Date('2027-01-05T08:00:00Z'));
  expect((await pending).status).toBe(503);
});

it('keeps verified rows if the shared deadline expires during optional difficulty only', async () => {
  const deadline = new AbortController();
  const timer = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(deadline.signal);
  const read = vi.spyOn(primary, 'readCurrentFrozenPrimaryIdentity').mockResolvedValue(main);
  try {
    db.rpc.mockReturnValueOnce({ abortSignal: async (signal: AbortSignal) => {
      deadline.abort();
      signal.throwIfAborted();
    } });
    const response = await request();
    expect(deadline.signal.aborted).toBe(true);
    expect(response.status).toBe(200);
    expect((await response.json()).rows).toEqual([{ ...main, title: 'All Eras', kind: 'primary', difficulty: 'Unrated' }]);

    const cancel = new AbortController();
    db.rpc.mockReturnValueOnce({ abortSignal: async () => { cancel.abort(); throw Error(); } });
    expect((await GET(new Request('https://test.example/api/daily/today', { signal: cancel.signal }))).status).toBe(503);

    timer.mockReturnValueOnce(deadline.signal);
    expect((await request()).status).toBe(503);
  } finally {
    timer.mockRestore();
    read.mockRestore();
  }
});
