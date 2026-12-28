// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { POINTS_V3_DAILY_RULESET_VERSION, POINTS_V4_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import { useDailyGameComparisons } from './useDailyGameComparisons';

const client = vi.hoisted(() => ({ readScorecard: vi.fn(), readCompleted: vi.fn() }));
vi.mock('./dailyNineComparisonClient', () => ({ createBrowserDailyNineComparisonClient: () => client }));

it('retains at-bat snapshots while deferring the hidden whole-game read through the final out', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const root = createRoot(document.createElement('div'));
  client.readScorecard.mockResolvedValue([]);
  client.readCompleted.mockImplementation(() => new Promise(() => {}));
  type Input = Parameters<typeof useDailyGameComparisons>[0];
  const puzzle = { id: 'daily-2026-12-28', puzzleNumber: 1, puzzleDate: '2026-12-28', pitches: [] } as unknown as Input['puzzle'];
  const zero = { completed: true, points: 0 };
  function Probe({ phase }: { phase: string }) {
    useDailyGameComparisons({
      puzzle, currentPitch: null, submittedResult: null,
      hasLoadedSavedState: phase !== 'loading', editionPractice: phase === 'practice',
      comparisonExcludedResultId: 'attempt-one',
      pendingAdvance: phase === 'final' ? { points: zero } as Input['pendingAdvance'] : null,
      gameState: {
        rulesetVersion: phase === 'legacy' ? POINTS_V3_DAILY_RULESET_VERSION : POINTS_V4_DAILY_RULESET_VERSION,
        completedPitchLines: [], points: { points: 0, completed: phase === 'results' },
      } as unknown as Input['gameState'],
    });
    return null;
  }
  const render = (phase: string) => act(async () => { root.render(createElement(Probe, { phase })); });
  try {
    await render('loading');
    await render('practice');
    expect(client.readScorecard).not.toHaveBeenCalled();
    await render('active');
    await render('active');
    expect(client.readScorecard).toHaveBeenCalledTimes(1);
    expect(client.readCompleted).not.toHaveBeenCalled();
    await render('final');
    expect(client.readScorecard).toHaveBeenCalledTimes(2);
    expect(client.readCompleted).toHaveBeenCalledTimes(1);
    expect(client.readCompleted.mock.calls[0]?.[0]).toMatchObject({ excludedResultId: 'attempt-one' });
    await render('results');
    expect(client.readCompleted).toHaveBeenCalledTimes(1);
    await act(async () => { root.render(null); });
    await render('results');
    expect(client.readCompleted).toHaveBeenCalledTimes(2);
    await render('legacy');
    expect(client.readCompleted).toHaveBeenCalledTimes(3);
  } finally {
    await act(async () => { root.unmount(); });
    vi.unstubAllGlobals();
  }
});
