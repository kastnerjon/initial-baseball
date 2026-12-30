import { describe, expect, it } from 'vitest';
import { createDailyNineAtBatDistributionPresentation } from './dailyNineAtBatDistributionPresentation';

const example = {
  status: 'success' as const,
  rulesetVersion: 'points-v4' as const,
  ownPoints: 2,
  resolvedAtBatCount: 100,
  averagePoints: 1.72,
  strictLowerAtBatRate: 0.46,
  scoreHistogram: [18, 12, 16, 0, 24, 0, 18, 0, 12],
};

describe('Daily Nine at-bat distribution presentation', () => {
  it('renders the exact six v4 outcome buckets using the authoritative histogram', () => {
    const result = createDailyNineAtBatDistributionPresentation(example);
    expect(result?.total).toBe(100);
    expect(result?.percentile).toBe(70);
    expect(result?.bars.map(bar => [bar.points, bar.count, bar.selected])).toEqual([
      [4, 12, false], [3, 18, false], [2, 24, true],
      [1, 16, false], [0.5, 12, false], [0, 18, false],
    ]);
  });

  it('uses even one real peer result and preserves the zero-percent other buckets', () => {
    const one = createDailyNineAtBatDistributionPresentation({
      ...example,
      ownPoints: 0,
      resolvedAtBatCount: 1,
      averagePoints: 0,
      strictLowerAtBatRate: 0,
      scoreHistogram: [1, 0, 0, 0, 0, 0, 0, 0, 0],
    });
    expect(one?.percentile).toBe(100);
    expect(one?.bars[5]).toMatchObject({ points: 0, count: 1, selected: true });
    expect(one?.bars[0]).toMatchObject({ points: 4, count: 0 });
  });

  it('does not invent data for older rulesets, missing histograms or unsupported buckets', () => {
    expect(createDailyNineAtBatDistributionPresentation({ ...example, rulesetVersion: 'points-v3' })).toBeNull();
    expect(createDailyNineAtBatDistributionPresentation({ ...example, ownPoints: 1.5 })).toBeNull();
    const { scoreHistogram: _unusedHistogram, ...withoutHistogram } = example;
    expect(createDailyNineAtBatDistributionPresentation(withoutHistogram)).toBeNull();
    expect(createDailyNineAtBatDistributionPresentation({ ...example, resolvedAtBatCount: 0 })).toBeNull();
    expect(createDailyNineAtBatDistributionPresentation({
      ...example, scoreHistogram: [18, 12, 16, 1, 24, 0, 18, 0, 12],
    })).toBeNull();
    expect(createDailyNineAtBatDistributionPresentation({
      ...example, scoreHistogram: [18, 12, 16, 0, 24, 0, 18, 0, 11],
    })).toBeNull();
  });
});
