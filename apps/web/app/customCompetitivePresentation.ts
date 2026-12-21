import { comparisonRate, deriveScoreDistribution } from '@initial-baseball/daily/comparison';
import { getDailyOutcomePoints } from '@initial-baseball/engine';
import type { CustomActiveComparison, CustomCompetitiveSnapshot } from './customCompetitiveSnapshot';
import type { DailyNineCompletedComparisonState } from './useDailyNineCompletedComparison';
import type { DailyNineScorecardComparisons } from './useDailyNineScorecardComparisons';

const rulesetVersion='points-v4' as const;
const validAtBatPoints=new Set<number>((['K','BB','1B','2B','3B','HR'] as const)
  .map(outcome=>getDailyOutcomePoints(rulesetVersion,outcome)));

/** One server snapshot, shared Daily scoring and percentile calculations.
 * Reject inconsistent local/remote completion identities before rendering. */
export function createCustomCompetitivePresentation(snapshot: CustomCompetitiveSnapshot,
  atBatCount: number, ownPoints: number): {
    completed: DailyNineCompletedComparisonState; comparisons: DailyNineScorecardComparisons;
  } {
  if (snapshot.atBatCount!==atBatCount || snapshot.ownPoints!==ownPoints)
    throw new Error('Custom completion mismatch.');
  const count=snapshot.eligibleCount-1;
  const { total, comparisons } = createCustomPeerPresentation({
    atBatCount, peerCount: count, buckets: snapshot.buckets,
  });
  const comparison={completedGameCount:count,scoreHistogram:total.scoreHistogram,rulesetVersion};
  const completed: DailyNineCompletedComparisonState={
    status:'success',ownPoints,...comparison,averageTotalPoints:total.averageTotalPoints,
    strictLowerFinishRate:comparisonRate(comparison,ownPoints,atBatCount,false),
    inclusiveFinishPercentile:comparisonRate(comparison,ownPoints,atBatCount,true),
  };
  return {completed,comparisons};
}

/** The same peer distributions feed active and completed Custom views. */
export function createCustomPeerPresentation({ atBatCount, peerCount: count, buckets }: Pick<CustomActiveComparison, 'atBatCount' | 'peerCount' | 'buckets'>) {
  const distributions=Array.from({length:atBatCount+1},(_,pitch)=>{
    const scoreBuckets=buckets.filter(b=>b.pitchNumber===pitch);
    if (pitch!==0 && scoreBuckets.some(b=>!validAtBatPoints.has(b.points)))
      throw new Error('Invalid Custom at-bat score.');
    const result=deriveScoreDistribution(rulesetVersion,pitch===0?atBatCount:1,{scoreBuckets});
    if (result.completedGameCount!==count) throw new Error('Custom peer population mismatch.');
    return result;
  });
  const total=distributions[0]!;
  const perBatTotal=distributions.slice(1).reduce((sum,d)=>sum+d.totalPoints,0);
  if (!Number.isSafeInteger(perBatTotal*2) || total.totalPoints!==perBatTotal)
    throw new Error('Custom peer score totals mismatch.');
  const comparisons: DailyNineScorecardComparisons={};
  for(let pitch=1;pitch<=atBatCount;pitch++){
    const d=distributions[pitch]!;
    comparisons[pitch]={status:'success',rulesetVersion,scoreHistogram:d.scoreHistogram,
      resolvedAtBatCount:count,averagePoints:d.averageTotalPoints};
  }
  return { total, comparisons };
}
