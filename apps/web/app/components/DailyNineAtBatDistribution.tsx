import React from 'react';
import type { DailyNineDistributionPresentation } from '../dailyNineAtBatDistributionPresentation';
import { formatDailyNinePercentileOrdinal } from '../formatDailyNinePercentileOrdinal';
import { ScoreBreakdownChart } from './ScoreBreakdownChart';

export function DailyNineAtBatDistribution({ presentation, standaloneAverage }: {
  presentation: DailyNineDistributionPresentation;
  /** The row or result tiles already show both metrics in normal gameplay. */
  standaloneAverage?: string;
}) {
  return <>
    <ScoreBreakdownChart data={presentation} peers label="At-bat score distribution" />
    <p className={standaloneAverage === undefined ? 'sr-only' : 'at-bat-comparison-note'}>
      {standaloneAverage !== undefined && `Average: ${standaloneAverage} pts · `}
      {`${formatDailyNinePercentileOrdinal(presentation.percentile)} Percentile · Your score was at or above ${presentation.percentile}% of other results (ties count).`}
    </p>
  </>;
}
