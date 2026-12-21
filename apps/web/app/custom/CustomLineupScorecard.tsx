import React, { type JSX } from 'react';
import { getDailyPointsRange } from '@initial-baseball/engine';
import type { DailyCompletedAtBat } from '@initial-baseball/shared';
import type { CustomLineupV2PublicAtBat } from '../customLineupV2BrowserTransport';
import { DailyNineYourNine } from '../components/DailyNineYourNine';
import { DailyNineCompletedComparison } from '../components/DailyNineCompletedComparison';
import { createDailyScorecardPoints, type DailyScorecardAnswers } from '../dailyScorecard';
import { createDailyNineScorecardRows } from '../dailyNineScorecardComparisonPresentation';

import type { DailyNineCompletedComparisonState } from '../useDailyNineCompletedComparison';
import type { DailyNineScorecardComparisons } from '../useDailyNineScorecardComparisons';

type Props = {
  atBats: readonly CustomLineupV2PublicAtBat[];
  completedAtBats: readonly DailyCompletedAtBat[];
  currentPitch: number | null;
  strikeLimit?: number;
  strikeCount?: number;
  answers?: DailyScorecardAnswers;
  completedComparison?: DailyNineCompletedComparisonState;
  comparisons?: DailyNineScorecardComparisons;
  showCompletedSummary?: boolean;
};

/** Only authorized terminal rows enter the shared scorecard. */
export function CustomLineupScorecard({
  atBats, completedAtBats, currentPitch, strikeLimit = 3, strikeCount = 0, answers = {},
  completedComparison, comparisons = {}, showCompletedSummary = true,
}: Props): JSX.Element {
  const facts = [...completedAtBats];
  const points = createDailyScorecardPoints(facts, 'points-v4');
  const score = Object.values(points).reduce((a,b) => a + b, 0);
  const maximum = getDailyPointsRange('points-v4', atBats.length)!.maximumPoints;
  const complete = showCompletedSummary && currentPitch === null && facts.length === atBats.length && maximum > 0;
  return <>
    {complete && <section className="refined-results-summary" aria-label="Summary">
      <h2 className="your-nine-heading">Summary</h2>
      <DailyNineCompletedComparison points={score} currentPointsV4 state={completedComparison ?? { status: 'idle' }} />
      <p>{score} / {maximum} pts · {Math.round(100 * score / maximum)}%</p>
    </section>}
    <DailyNineYourNine rows={createDailyNineScorecardRows(facts, points, comparisons)}
      answers={answers} points={points} comparisons={comparisons} totalPoints={score}
      {...(completedComparison === undefined ? {} : {completedComparison})}
      totalAtBats={atBats.length} heading="Your lineup" strikeLimit={strikeLimit}
      {...(complete ? { completedRefined: true } : { currentAtBatNumber: currentPitch,
        currentAtBatInitials: currentPitch ? atBats[currentPitch - 1]!.initials : '', strikeCount })}
      practiceOnly={completedComparison === undefined} />
  </>;
}
