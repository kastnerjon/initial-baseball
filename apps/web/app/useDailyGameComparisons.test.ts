// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POINTS_V3_DAILY_RULESET_VERSION, POINTS_V4_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import { useDailyGameComparisons } from './useDailyGameComparisons';

const request = vi.fn();
const primary = 'daily-2026-12-28';
const archive = 'archive-beta-v1-daily-1';
const zero = { completed: true, points: 0 };
type Input = Parameters<typeof useDailyGameComparisons>[0];
let root: ReturnType<typeof createRoot>;
let latest: ReturnType<typeof useDailyGameComparisons>;

function Probe({ phase, id, own }: { phase: string; id: string; own: string }) {
  latest = useDailyGameComparisons({
    puzzle: { id, puzzleNumber: 1, puzzleDate: '2026-12-28', pitches: [] } as unknown as Input['puzzle'],
    currentPitch: null, submittedResult: null, hasLoadedSavedState: phase !== 'loading',
    editionPractice: phase === 'practice', comparisonExcludedResultId: id.startsWith('daily-ed-') ? null : own,
    pendingAdvance: phase === 'final' ? { points: zero } as Input['pendingAdvance'] : null,
    gameState: {
      rulesetVersion: phase === 'legacy' ? POINTS_V3_DAILY_RULESET_VERSION : POINTS_V4_DAILY_RULESET_VERSION,
      completedPitchLines: [], points: { points: 0, completed: phase === 'results' },
    } as unknown as Input['gameState'],
  });
  return null;
}

function render(phase: string, id = primary, own = 'first') {
  return act(async () => { root.render(createElement(Probe, { phase, id, own })); });
}

function pair(id = primary, excludedResultId = 'first') {
  const key = { puzzleId: id, puzzleDate: '2026-12-28', puzzleNumber: 1, rulesetVersion: 'points-v4', excludedResultId };
  const common = { schemaVersion: 1, freshness: { sourceReadAt: '2026-12-28T12:00:00Z', cacheStatus: 'live' } };
  const scorecard = Array.from({ length: 9 }, (_, i) => ({ ...common, kind: 'at-bat', comparison: {
    ...key, pitchNumber: i + 1, resolvedAtBatCount: 0, averagePoints: null,
  } }));
  return { scorecard, completed: { ...common, kind: 'completed', comparison: {
    ...key, completedGameCount: 1, averageTotalPoints: 0, scoreHistogram: [1, ...Array(72).fill(0)],
  } } };
}
const reply = (payload: unknown) => ({ ok: true, status: 200, json: async () => payload });
const slot = () => latest.scorecardComparisons.comparisons[1]?.status;
const total = () => latest.completedComparison.state.status;
const advance = () => act(async () => { await vi.advanceTimersByTimeAsync(2000); });
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', request.mockReset().mockImplementation(() => new Promise(() => {})));
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('reads only slots while active, combines once at the final out and once on reopen, and keeps legacy reads', async () => {
  await render('loading');
  await render('practice');
  expect(request).not.toHaveBeenCalled();
  request.mockResolvedValueOnce(reply(pair().scorecard));
  await render('active');
  await render('active');
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0]?.[0]).not.toContain('include=completed');
  request.mockResolvedValueOnce(reply(pair()));
  await render('final');
  await render('results');
  await advance();
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1]?.[0]).toContain('pitch=all&puzzleId=' + primary + '&include=completed&excludeResultId=first');
  expect(latest.completedComparison.state).toMatchObject({ status: 'success', ownPoints: 0 });
  expect(slot()).toBe('success');
  await act(async () => { root.render(null); });
  await render('results');
  expect(request).toHaveBeenCalledTimes(3);
  await render('legacy');
  expect(request).toHaveBeenCalledTimes(5);
  expect(request.mock.calls.slice(3).some(([url]) => url.startsWith('/api/daily/comparison/completed?'))).toBe(true);
});

it('keeps a matching archive total while retrying only mismatched slots once', async () => {
  const body = pair(archive);
  body.scorecard[5]!.comparison.excludedResultId = 'other';
  request.mockResolvedValueOnce(reply(body)).mockResolvedValueOnce(reply(pair(archive).scorecard));
  await render('results', archive);
  expect([total(), slot()]).toEqual(['success', 'loading']);
  await advance();
  await advance();
  expect([total(), slot()]).toEqual(['success', 'success']);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1]?.[0]).toContain('pitch=all&puzzleId=' + archive + '&excludeResultId=first');
});

it('keeps valid slots for unavailable, wrong-puzzle and invalid histogram totals', async () => {
  for (const own of ['missing', 'other', 'bad-histogram']) {
    const data = pair(primary, own);
    const completed = own === 'missing' ? null : pair(own === 'other' ? archive : primary, own).completed;
    if (own === 'bad-histogram' && completed) completed.comparison.scoreHistogram = [];
    request.mockResolvedValueOnce(reply({ ...data, completed }));
    await render('results', primary, own);
    await advance();
    expect([slot(), total()]).toEqual(['success', 'unavailable']);
  }
  expect(request).toHaveBeenCalledTimes(3);
});

it('aborts stale work and ignores late results, even after the exclusion changes', async () => {
  let resolve!: (value: unknown) => void;
  request.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  await render('results');
  await render('results', primary, 'second');
  expect(request.mock.calls[0]?.[1].signal.aborted).toBe(true);
  await act(async () => { resolve(reply(pair())); });
  expect([slot(), total()]).toEqual(['loading', 'loading']);
  await render('results', archive);
  expect(request.mock.calls[1]?.[1].signal.aborted).toBe(true);
  await render('results', 'daily-ed-v1-12345678-1234-4234-8234-123456789012');
  expect(request.mock.calls[3]?.[0]).toContain('/api/daily/editions/');
});

it('accepts the pre-upgrade array and fetches only the missing total', async () => {
  request.mockResolvedValueOnce(reply(pair().scorecard)).mockResolvedValueOnce(reply(pair().completed));
  await render('results');
  expect([slot(), total()]).toEqual(['success', 'success']);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1]?.[0]).toContain('/api/daily/comparison/completed?');
});
