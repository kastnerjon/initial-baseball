import { describe, expect, it, vi } from 'vitest';
import { createDailyNineComparisonClient } from '../dailyNineComparisonClient';
import type { BrowserCompletedGame } from '../browserCompletedGameHistory';
import { loadResultPercentile, readResultPercentiles, resultComparisonKey } from './resultPercentiles';

const game: BrowserCompletedGame = {
  key: 'saved', puzzleId: 'daily-2026-10-01-editorial-12345678', puzzleDate: '2026-10-01',
  puzzleNumber: 1, mode: 'Daily', rulesetVersion: 'points-v4', submissionStatus: 'submitted',
  comparisonResultId: 'own-id', score: 24.5, maximum: 36, totalAtBats: 9, atBats: [],
};
const signal = new AbortController().signal;
function payload(g = game, scores = [0, 24.5, 24.5, 36]) {
  return { schemaVersion: 1, kind: 'completed', comparison: {
    puzzleId: g.puzzleId, puzzleDate: g.puzzleDate, puzzleNumber: g.puzzleNumber,
    rulesetVersion: g.rulesetVersion, ...(g.comparisonResultId ? { excludedResultId: g.comparisonResultId } : {}),
    completedGameCount: scores.length,
    averageTotalPoints: scores.length ? scores.reduce((a,b) => a+b,0)/scores.length : null,
    scoreHistogram: Array.from({ length: 73 }, (_, i) => scores.filter(s => s === i/2).length),
  }, freshness: { sourceReadAt: '2026-12-06T00:00:00Z', cacheStatus: 'live' } };
}
function client(value: unknown) {
  const request = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => value });
  return { ...createDailyNineComparisonClient({ request }), request };
}

describe('Saved results percentile', () => {
  it('uses the current tie-inclusive domain formula and excludes the own submitted result', async () => {
    const api = client(payload());
    expect(await loadResultPercentile(game, api, signal)).toBe('75th');
    expect(api.request.mock.calls[0]?.[0]).toContain('excludeResultId=own-id');
  });
  it('uses exact Archive and edition paths, with cookie-owned edition exclusion', async () => {
    const archive = { ...game, mode: 'Archive' as const, puzzleId: 'archive-beta-v1-daily-1' };
    const a = client(payload(archive));
    expect(await loadResultPercentile(archive, a, signal)).toBe('75th');
    expect(a.request.mock.calls[0]?.[0]).toContain('puzzleId=archive-beta-v1-daily-1');
    const edition = { ...game, puzzleId: 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08', comparisonResultId: undefined } as unknown as BrowserCompletedGame;
    const b = client(payload(edition));
    expect(await loadResultPercentile(edition, b, signal)).toBe('75th');
    expect(b.request.mock.calls[0]?.[0]).toContain('/api/daily/editions/' + edition.puzzleId + '/comparison/completed');
    expect(b.request.mock.calls[0]?.[0]).not.toContain('excludeResultId');
  });
  it('does not request unsupported, unsubmitted, or missing-exclusion primary games', async () => {
    const api = client(payload());
    for (const g of [{ ...game, rulesetVersion: 'points-v3' }, { ...game, submissionStatus: 'pending' as const },
      { ...game, comparisonResultId: undefined } as unknown as BrowserCompletedGame]) {
      expect(resultComparisonKey(g)).toBeNull();
      expect(await loadResultPercentile(g, api, signal)).toBeNull();
    }
    expect(api.request).not.toHaveBeenCalled();
  });
  it('never displays an invented percentile for empty, wrong-cohort, malformed or failed reads', async () => {
    expect(await loadResultPercentile(game, client(payload(game, [])), signal)).toBeNull();
    expect(await loadResultPercentile(game, client(payload({ ...game, puzzleId: 'other' })), signal)).toBeNull();
    const malformed = payload();
    malformed.comparison.scoreHistogram[0] = 99;
    expect(await loadResultPercentile(game, client(malformed), signal)).toBeNull();
    const unavailable = { readCompleted: vi.fn().mockRejectedValue(new Error('unavailable')) };
    expect(await loadResultPercentile(game, unavailable, signal)).toBeNull();
  });
  it('bounds concurrent reads and never emits results after cancellation', async () => {
    let active = 0, peak = 0;
    const release: Array<() => void> = [];
    const api = { readCompleted: vi.fn(async () => {
      active++; peak = Math.max(peak, active);
      await new Promise<void>(resolve => release.push(resolve));
      active--;
      throw Error('test');
    }) };
    const controller = new AbortController();
    const onResult = vi.fn();
    const operation = readResultPercentiles(Array.from({length: 15}, (_, i) => ({ ...game, key: String(i) })), api, controller.signal, onResult);
    expect(peak).toBe(3);
    controller.abort();
    release.forEach(resolve => resolve());
    await operation;
    expect(api.readCompleted).toHaveBeenCalledTimes(3);
    expect(onResult).not.toHaveBeenCalled();
  });
});

it('reuses reads across searches but refreshes after rereading storage with the same key', async () => {
  const api = client(payload());
  const cache = new WeakMap<BrowserCompletedGame, string | null>();
  const onResult = vi.fn();
  await readResultPercentiles([game], api, signal, onResult, cache);
  await readResultPercentiles([game], api, signal, onResult, cache);
  expect(api.request).toHaveBeenCalledTimes(1);
  expect(onResult).toHaveBeenLastCalledWith(game.key, '75th');
  await readResultPercentiles([{ ...game, score: 36 }], api, signal, onResult, cache);
  expect(api.request).toHaveBeenCalledTimes(2);
  expect(onResult).toHaveBeenLastCalledWith(game.key, '100th');
});
