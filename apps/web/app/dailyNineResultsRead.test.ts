import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET } from './api/daily/comparison/at-bat/route';

const { puzzle, rpc } = vi.hoisted(() => ({ puzzle: vi.fn(), rpc: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('./serverCanonicalRuntime', () => ({ getAuthoritativeDailyResultPuzzle: puzzle }));
vi.mock('./serverSupabaseClient', () => ({
  createServerSupabaseClient: () => ({ rpc }),
  ServerSupabaseConfigurationError: class extends Error {},
}));

const id = 'daily-2026-09-19-editorial-a9429f70';
const date = '2026-09-19';
const slots = 'daily_nine_scorecard_buckets_v1';
const totals = 'daily_nine_completed_score_buckets_v2';
const fetchResult = (identity = id, ruleset = 'points-v4') => GET(new Request(
  'http://localhost/api/daily/comparison/at-bat?pitch=all&include=completed&excludeResultId=own'
  + '&puzzleId=' + identity + '&date=' + date + '&ruleset=' + ruleset,
));
const success = { data: [], error: null };
const unavailable = { data: null, error: { message: 'sensitive provider diagnostic' } };

beforeEach(() => {
  vi.stubEnv('DAILY_NINE_COMPARISON_READS_DISABLED', 'false');
  puzzle.mockReset().mockResolvedValue({ id, puzzleDate: date, puzzleNumber: 146 });
  rpc.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('does one authoritative read and two parallel aggregates with the same exclusion', async () => {
  let release!: (value: typeof success) => void;
  const pending = new Promise<typeof success>(resolve => { release = resolve; });
  rpc.mockImplementation((name: string) => ({
    abortSignal: (signal: AbortSignal) => {
      expect(signal.aborted).toBe(false);
      if (name === slots) return pending;
      release(success);
      return Promise.resolve({ data: [{ points: 20, result_count: 2 }], error: null });
    },
  }));
  const response = await fetchResult();
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(puzzle.mock.calls).toEqual([[id, date]]);
  const key = { p_puzzle_id: id, p_puzzle_date: date, p_puzzle_number: 146,
    p_ruleset_version: 'points-v4', p_excluded_result_id: 'own' };
  expect(rpc.mock.calls).toEqual([[slots, key], [totals, key]]);
  const result = await response.json();
  expect(result.scorecard).toHaveLength(9);
  expect(result.scorecard[8].comparison).toMatchObject({ pitchNumber: 9, resolvedAtBatCount: 0 });
  expect(result.completed.comparison).toMatchObject({ completedGameCount: 2, averageTotalPoints: 20 });
});

it('fails closed before statistics on disabled, unsupported, secondary or mismatched identities', async () => {
  vi.stubEnv('DAILY_NINE_COMPARISON_READS_DISABLED', 'true');
  expect((await fetchResult()).status).toBe(404);
  vi.stubEnv('DAILY_NINE_COMPARISON_READS_DISABLED', 'false');
  expect((await fetchResult('')).status).toBe(400);
  expect((await fetchResult(id, 'points-v3')).status).toBe(400);
  expect((await fetchResult('daily-ed-v1-123')).status).toBe(404);
  expect(puzzle).not.toHaveBeenCalled();
  expect((await fetchResult('mismatch')).status).toBe(404);
  expect(rpc).not.toHaveBeenCalled();
});

it.each([slots, totals, 'both'])('isolates %s failure and suppresses raw errors', async failed => {
  rpc.mockImplementation((name: string) => ({
    abortSignal: async () => failed === 'both' || failed === name ? unavailable : success,
  }));
  const response = await fetchResult();
  expect(response.status).toBe(failed === 'both' ? 503 : 200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json();
  expect(JSON.stringify(result)).not.toContain('sensitive provider');
  if (failed !== 'both') {
    expect(result.completed === null).toBe(failed === totals);
    expect(result.scorecard === null).toBe(failed === slots);
  }
});

it('still returns all slots if the completed aggregate times out', async () => {
  const deadline = new AbortController();
  vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(new AbortController().signal)
    .mockReturnValueOnce(deadline.signal);
  rpc.mockImplementation((name: string) => ({
    abortSignal: (signal: AbortSignal) => {
      if (name === slots) return Promise.resolve(success);
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new Error('deadline')), { once: true });
        queueMicrotask(() => deadline.abort());
      });
    },
  }));
  const response = await fetchResult();
  const result = await response.json();
  expect(result.completed).toBeNull();
  expect(result.scorecard).toHaveLength(9);
});
