import { POINTS_V4_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import { getDailyNineInclusiveAtBatPercentile } from '@initial-baseball/daily/comparison';
import type { DailyNineAtBatComparisonState } from './dailyNineAtBatComparisonState';
import { scoreBars, type ScoreBars } from './atBatBars';

type SuccessfulAtBat = Extract<DailyNineAtBatComparisonState, { status: 'success' }>;
export type DailyNineDistributionPresentation = ScoreBars & { percentile: number };

/** Match the completed lineup's high-to-low buckets and reject unsupported personal scores. */
export function createDailyNineAtBatDistributionPresentation(
  state: SuccessfulAtBat,
): DailyNineDistributionPresentation | null {
  const { rulesetVersion, scoreHistogram, resolvedAtBatCount, ownPoints } = state;
  if (rulesetVersion !== POINTS_V4_DAILY_RULESET_VERSION || !scoreHistogram) return null;
  const data = scoreBars(scoreHistogram, resolvedAtBatCount, ownPoints);
  if (!data?.bars.some(bar => bar.selected)) return null;
  const inclusiveRate = getDailyNineInclusiveAtBatPercentile({
    rulesetVersion, resolvedAtBatCount, scoreHistogram,
  }, ownPoints);
  return inclusiveRate === null ? null : { ...data, percentile: Math.round(inclusiveRate * 100) };
}
