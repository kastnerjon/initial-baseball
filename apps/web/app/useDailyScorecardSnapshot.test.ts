// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useDailyScorecardSnapshot } from './useDailyScorecardSnapshot';

const readScorecard = vi.hoisted(() => vi.fn());
vi.mock('./dailyNineComparisonClient', () => ({
  createBrowserDailyNineComparisonClient: () => ({ readScorecard }),
}));

it('reads on open, completion and reopen, cancels stale work and retries only errors', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const root = createRoot(document.createElement('div'));
  const key = { puzzleId: 'id', puzzleDate: '2026-12-28', puzzleNumber: 1, rulesetVersion: 'points-v4' } as const;
  const empty = [{ pitchNumber: 1, resolvedAtBatCount: 0, averagePoints: null }];
  readScorecard.mockResolvedValue(empty);
  let latest: ReturnType<typeof useDailyScorecardSnapshot> | undefined;
  function Probe({ ownPoints, id }: { ownPoints: number | null; id: string }) {
    latest = useDailyScorecardSnapshot({ key: { ...key, excludedResultId: id }, ownPoints });
    return null;
  }
  const render = async (ownPoints: number | null, id = 'first') => {
    await act(async () => { root.render(createElement(Probe, { ownPoints, id })); });
  };
  const advance = () => act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  try {
    await render(null);
    await render(null);
    await advance();
    expect(readScorecard).toHaveBeenCalledTimes(1);
    expect(latest?.comparisons[1]?.status).toBe('success');
    await render(0);
    await render(0);
    expect(readScorecard).toHaveBeenCalledTimes(2);
    await act(async () => { root.render(null); });
    await render(0);
    expect(readScorecard).toHaveBeenCalledTimes(3);
    readScorecard.mockRejectedValueOnce(new Error('offline'));
    await render(0, 'second');
    expect(readScorecard.mock.calls[2]?.[1].aborted).toBe(true);
    expect(latest?.comparisons[1]?.status).toBe('loading');
    await advance();
    expect(readScorecard).toHaveBeenCalledTimes(5);
    expect(latest?.comparisons[1]?.status).toBe('success');
    await advance();
    expect(readScorecard).toHaveBeenCalledTimes(5);
  } finally {
    await act(async () => { root.unmount(); });
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
