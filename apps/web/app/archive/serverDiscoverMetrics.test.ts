import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const mock = vi.hoisted(() => ({ rpc: vi.fn(), puzzle: vi.fn(), db: vi.fn(), enabled: vi.fn() }));
vi.mock('../serverAuthoritativeOriginalPrimary', () => ({ readCurrentFrozenPrimaryIdentity: mock.puzzle }));
vi.mock('../originalPrimaryReadAvailability', () => ({ isAuthoritativeOriginalPrimaryReadEnabled: () => true }));
vi.mock('../serverSupabaseClient', () => ({ createServerSupabaseClient: mock.db }));
vi.mock('../serverOfficialDailyEditionChoice', () => ({ getOfficialDailyEditionPlayMode: (row: { competitionMode?: string }) => row.competitionMode === 'ranked' ? 'ranked' : 'practice' }));
vi.mock('../dailyNineComparisonHttp', () => ({ isDailyNineComparisonReadApiEnabled: mock.enabled }));
import { readDiscoverMetrics } from './serverDiscoverMetrics';
import type { UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';
const date = '2026-12-16';
const id = 'daily-2026-12-16-editorial-12345678';
const ranked = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
const practice = 'daily-ed-v1-6077ee21-9370-4cf3-aa21-74c50b485591';
const page: UnifiedArchivePage = { dates: [{ puzzleDate: date, editions: [
  { kind: 'current-primary', puzzleDate: date, puzzleNumber: 234, editionNumber: 1, title: 'Daily Nine (All Eras)', puzzleId: null },
  { kind: 'official-secondary', puzzleDate: date, puzzleNumber: 234, editionNumber: 2, title: 'Named', puzzleId: ranked, competitionMode: 'ranked' },
  { kind: 'official-secondary', puzzleDate: date, puzzleNumber: 234, editionNumber: 3, title: 'Practice', puzzleId: practice, competitionMode: 'legacy-practice' },
] }], nextCursor: null };

const current = { puzzleId: id, puzzleDate: date, puzzleNumber: 234 };
const named = { id: ranked, day: date, number: 234 };
const single = 'daily_nine_completed_score_buckets_v2';
const bulk = 'discover_official_buckets_v1';
const ok = (data: unknown) => ({ abortSignal: async () => ({ data, error: null }) });

function month(length: number): UnifiedArchivePage {
  return { nextCursor: null, dates: Array.from({ length }, (_, i) => {
    const puzzleDate = new Date(Date.UTC(2026, 11, 6 + i)).toISOString().slice(0, 10);
    return { puzzleDate, editions: [{ kind: 'sealed-primary', editionNumber: 1, title: 'Puzzle 1',
      puzzleDate, puzzleId: 'daily-' + puzzleDate + '-editorial-12345678', puzzleNumber: 224 + i } as const] };
  }) };
}

function monthKeys(input: UnifiedArchivePage) {
  return input.dates.map(({ editions }) => {
    const entry = editions[0]!;
    return { id: entry.puzzleId!, day: entry.puzzleDate, number: entry.puzzleNumber };
  });
}

describe('Discover aggregate read', () => {
  beforeEach(() => {
    mock.db.mockReturnValue({ rpc: mock.rpc });
    mock.enabled.mockReturnValue(true);
    mock.puzzle.mockResolvedValue({ ...current, private: 'hidden' });
    mock.rpc.mockReset().mockImplementation((name: string) => name === single
      ? ok([{ points: 12, result_count: 1 }]) : ok([{ ...named, buckets: [], private: 'hidden' }]));
  });
  it('uses current authoritative identity and exact ranked cohorts, exposes only scalar metrics', async () => {
    expect(await readDiscoverMetrics(page)).toEqual({currentIdentity:current,
      byPuzzleId:{[id]:{plays:1,average:12},[ranked]:{plays:0,average:null}}});
    expect(mock.rpc).toHaveBeenCalledTimes(2);
    expect(mock.rpc).toHaveBeenCalledWith(bulk, { p_keys: [named] });
    expect(mock.rpc).toHaveBeenCalledWith(single, { p_puzzle_id: id, p_puzzle_date: date, p_puzzle_number: 234,
      p_ruleset_version: 'points-v4', p_excluded_result_id: null });
  });
  it('resolves today for a calendar marker or status filter without comparing hidden games', async () => {
    const entry = page.dates[0]!.editions.find(e => e.kind === 'current-primary')!;
    const visible = month(1);
    const keys = monthKeys(visible);
    mock.rpc.mockReturnValue(ok(keys.map(key=>({...key,buckets:[]}))));
    const result = await readDiscoverMetrics(visible, entry);
    expect(result.currentIdentity).toEqual(current);
    expect(result.byPuzzleId[id]).toBeUndefined();
    expect(mock.rpc).toHaveBeenCalledWith(bulk, { p_keys: keys });
    expect(await readDiscoverMetrics({dates:[],nextCursor:null}, entry)).toEqual({currentIdentity:current,byPuzzleId:{}});
    expect(mock.rpc).toHaveBeenCalledOnce();
  });
  it('reads up to 31 sealed identities in one request and rejects oversized pages before IO', async () => {
    const input = month(31);
    const keys = monthKeys(input);
    mock.rpc.mockReturnValue(ok(keys.map((key, i) => ({ ...key, buckets: [
      { points: 0, result_count: 1 }, { points: '12.5', result_count: '1' }, { points: 36, result_count: 2 },
    ].slice(i === 0 ? 0 : 1) }))));
    const { byPuzzleId } = await readDiscoverMetrics(input);
    expect(Object.keys(byPuzzleId)).toHaveLength(31);
    expect(byPuzzleId[keys[0]!.id]).toEqual({ plays: 4, average: 21.125 });
    expect(byPuzzleId[keys[30]!.id]).toEqual({ plays: 3, average: 84.5 / 3 });
    expect(await readDiscoverMetrics(month(32))).toEqual({ byPuzzleId: {} });
    expect(mock.rpc).toHaveBeenCalledOnce();
    expect(mock.rpc).toHaveBeenCalledWith(bulk, { p_keys: keys });
  });
  it('rejects reordered, incomplete and invalid batches without falling back to single reads', async () => {
    const input = month(2);
    const rows = monthKeys(input).map(key => ({ ...key, buckets: [] }));
    const first = rows[0]!, second = rows[1]!;
    const bucket = { points: 12, result_count: 1 };
    const invalid = [[second, first], [first], [first, second, first], [first, { ...second, day: first.day }],
      [first, { ...second, number: first.number }], [first, { ...second, id: first.id }],
      [first, { ...second, buckets: [bucket, bucket] }],
      [first, { ...second, buckets: [{ points: 37, result_count: 1 }] }],
      [first, { ...second, buckets: [{ points: 9, result_count: 0 }] }]];
    for (const rows of invalid) {
      mock.rpc.mockReturnValue(ok(rows));
      expect(await readDiscoverMetrics(input)).toEqual({ byPuzzleId: {} });
    }
    expect(mock.rpc).toHaveBeenCalledTimes(invalid.length);
  });
  it('keeps navigation available on a metrics failure and does not fake zero results', async () => {
    mock.rpc.mockReturnValue({ abortSignal: async () => ({ error: { message: 'provider private' } }) });
    expect(await readDiscoverMetrics(page)).toEqual({ currentIdentity: current, byPuzzleId: {} });
  });
  it('honors disabled comparisons while preserving current navigation', async () => {
    mock.enabled.mockReturnValue(false);
    expect(await readDiscoverMetrics(page)).toEqual({ currentIdentity: current, byPuzzleId: {} });
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it('skips optional batch reads on saturation rather than queuing more work', async () => {
    const input = month(1);
    const rows = monthKeys(input).map(key => ({ ...key, buckets: [] }));
    mock.rpc.mockReturnValue(ok(rows));
    const results = await Promise.all(Array.from({ length: 7 }, () => readDiscoverMetrics(input)));
    expect(mock.rpc).toHaveBeenCalledTimes(6);
    expect(results[6]).toEqual({ byPuzzleId: {} });
    expect(Object.keys((await readDiscoverMetrics(input)).byPuzzleId)).toHaveLength(1);
  });
  it('bounds a stalled batch and retains current metrics independently', async () => {
    vi.useFakeTimers();
    try {
      let batchSignal: AbortSignal | undefined;
      mock.rpc.mockImplementation((name: string) => name === single ? ok([{ points: 0, result_count: 1 }]) : {
        abortSignal(signal: AbortSignal) {
          batchSignal = signal;
          return new Promise(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }));
        },
      });
      const pending = readDiscoverMetrics(page);
      await vi.advanceTimersByTimeAsync(2500);
      expect(await pending).toEqual({ currentIdentity: current, byPuzzleId: { [id]: { plays: 1, average: 0 } } });
      expect(batchSignal?.aborted).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it('bounds a stalled identity read and retains other completed aggregates', async () => {
    vi.useFakeTimers();
    try {
      mock.enabled.mockReturnValue(true);
      let identitySignal: AbortSignal | undefined;
      mock.puzzle.mockImplementation((_db, _date, signal: AbortSignal) => {
        identitySignal = signal;
        return new Promise(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }));
      });
      mock.rpc.mockReturnValue(ok([{ ...named, buckets: [{ points: 20, result_count: 2 }] }]));
      const pending = readDiscoverMetrics(page);
      await vi.advanceTimersByTimeAsync(2500);
      expect(await pending).toEqual({ byPuzzleId: { [ranked]: { plays: 2, average: 20 } } });
      expect(identitySignal?.aborted).toBe(true);
    } finally { vi.useRealTimers(); }
  });
});
