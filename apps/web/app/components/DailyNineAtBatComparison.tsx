'use client';

import { useId, useState, type JSX } from 'react';
import type { DailyNineAtBatComparisonState } from '../dailyNineAtBatComparisonState';
import { DailyNineAtBatDistribution } from './DailyNineAtBatDistribution';
import { createDailyNineAtBatDistributionPresentation } from '../dailyNineAtBatDistributionPresentation';
import { formatDailyScorecardPoints } from '../dailyScorecard';
import { formatDailyNinePercentileOrdinal } from '../formatDailyNinePercentileOrdinal';
import { getDailyNineInclusiveAtBatPercentile } from '@initial-baseball/daily/comparison';
import { POINTS_V4_DAILY_RULESET_VERSION } from '@initial-baseball/shared';

type DailyNineAtBatComparisonProps = {
  state: DailyNineAtBatComparisonState;
  /** Present only for resolved points-v4 play; comparison data may still be loading. */
  summaryPoints?: number;
  summaryOutcome?: string;
  careerStats?: JSX.Element | undefined;
  /** No competitive comparison or distribution exists for practice editions. */
  practiceOnly?: boolean;
};

export function DailyNineAtBatComparison({
  state, summaryPoints, summaryOutcome, careerStats, practiceOnly = false,
}: DailyNineAtBatComparisonProps): JSX.Element | null {
  if (state.status === 'idle' && summaryPoints === undefined) return null;

  const presentation = state.status === 'idle' ? null : createPresentation(state);
  const distribution = state.status === 'success'
    ? createDailyNineAtBatDistributionPresentation(state)
    : null;

  if (summaryPoints !== undefined) {
    return (
      <section className="at-bat-comparison at-bat-comparison-tiles" aria-label={practiceOnly ? 'At-bat score' : 'At-bat comparison'}>
        <div className="completed-comparison-metrics at-bat-summary-metrics" aria-label="Your at-bat performance" aria-live="polite">
          <div className="completed-comparison-tile completed-comparison-tile-score">
            <span className="completed-comparison-label">Your Score</span>
            <strong className="completed-comparison-score">{formatDailyScorecardPoints(summaryPoints)}</strong>
            {summaryOutcome === undefined ? null : <span className="sr-only">{`Outcome: ${summaryOutcome}`}</span>}
          </div>
          {practiceOnly ? null : <>
          <div className="completed-comparison-tile">
            <span className="completed-comparison-label">Avg Score</span>
            <strong className="completed-comparison-value">{presentation?.average ?? '—'}</strong>
          </div>
          <div className="completed-comparison-tile">
            <span className="completed-comparison-label">Percentile</span>
            <strong className="completed-comparison-value">{presentation?.percentile ?? '—'}</strong>
          </div>
          </>}
        </div>
        {!practiceOnly && distribution === null && (
          <p className="at-bat-comparison-note" role="status">{presentation?.note ?? 'Loading comparison…'}</p>
        )}
        <AtBatDetails
          careerStats={careerStats}
          scores={!practiceOnly && distribution !== null
            ? <DailyNineAtBatDistribution presentation={distribution} /> : null}
        />
      </section>
    );
  }

  // Narrow the historical fallback to states with authoritative ownPoints.
  if (state.status === 'idle' || presentation === null) return null;

  if (distribution !== null) {
    return (
      <section className="at-bat-comparison" aria-label="At-bat comparison" aria-live="polite">
        <DailyNineAtBatDistribution presentation={distribution} standaloneAverage={presentation.average} />
      </section>
    );
  }

  return (
    <section className="at-bat-comparison" aria-label="At-bat comparison" aria-live="polite">
      <div className="at-bat-comparison-values">
        <span className="at-bat-comparison-metric">
          <span className="at-bat-comparison-label">YOU</span>
          <strong className="at-bat-comparison-value">{state.ownPoints}</strong>
        </span>
        <span className="at-bat-comparison-metric">
          <span className="at-bat-comparison-label">AVG</span>
          <strong className="at-bat-comparison-value">{presentation.average}</strong>
        </span>
      </div>
      {presentation.averageStatus === null ? null : (
        <div className={`at-bat-comparison-performance at-bat-comparison-performance-${presentation.averageStatus}`}>
          {state.status === 'success'
            && state.rulesetVersion !== POINTS_V4_DAILY_RULESET_VERSION
            && state.strictLowerAtBatRate !== null ? (
            <strong className="at-bat-comparison-beat">{`BEAT ${Math.round(state.strictLowerAtBatRate * 100)}%`}</strong>
          ) : presentation.percentile === null ? null : (
            <strong className="at-bat-comparison-beat">{`${presentation.percentile} Percentile`}</strong>
          )}
          <span className="at-bat-comparison-average-status">{presentation.statusLabel}</span>
        </div>
      )}
      <p className="at-bat-comparison-note">{presentation.note}</p>
    </section>
  );
}

function AtBatDetails({ careerStats, scores }: {
  careerStats: JSX.Element | undefined;
  scores: JSX.Element | null;
}): JSX.Element | null {
  const id = useId();
  const [open, setOpen] = useState<'career' | 'scores' | null>(null);
  // A late comparison must not reopen a previously withdrawn distribution.
  if (open === 'scores' && !scores) setOpen(null);
  if (!careerStats && !scores) return null;

  return <>
    <div className="at-bat-detail-controls">
      {careerStats && (
        <button type="button" aria-controls={id + '-career'} aria-expanded={open === 'career'}
          onClick={() => setOpen(open === 'career' ? null : 'career')}>
          Full career stats
        </button>
      )}
      {scores && (
        <button type="button" aria-controls={id + '-scores'} aria-expanded={open === 'scores'}
          onClick={() => setOpen(open === 'scores' ? null : 'scores')}>
          How others scored
        </button>
      )}
    </div>
    {careerStats && (
      <div id={id + '-career'} className="player-season-stats" hidden={open !== 'career'}>
        {careerStats}
      </div>
    )}
    {scores && (
      <div id={id + '-scores'} className="at-bat-distribution-disclosure" hidden={open !== 'scores'}>
        {scores}
      </div>
    )}
  </>;
}

function createPresentation(
  state: Exclude<DailyNineAtBatComparisonState, { status: 'idle' }>,
): {
  average: string;
  percentile: string | null;
  averageStatus: 'above' | 'at-or-below' | null;
  statusLabel: string | null;
  note: string;
} {
  if (state.status === 'loading') {
    return {
      average: '…',
      percentile: null,
      averageStatus: null,
      statusLabel: null,
      note: 'Loading comparison…',
    };
  }
  if (state.status === 'unavailable') {
    return {
      average: '—',
      percentile: null,
      averageStatus: null,
      statusLabel: null,
      note: 'Comparison unavailable',
    };
  }

  const { resolvedAtBatCount: count, averagePoints } = state;
  if (count === 0) {
    return {
      average: '—',
      percentile: null,
      averageStatus: null,
      statusLabel: null,
      note: 'Waiting for another result',
    };
  }
  if (averagePoints === null) {
    return {
      average: '—',
      percentile: null,
      averageStatus: null,
      statusLabel: null,
      note: 'Comparison unavailable',
    };
  }

  const aboveAverage = state.ownPoints > averagePoints;
  return {
    average: averagePoints.toFixed(1),
    percentile: getDisplayPercentile(state),
    averageStatus: aboveAverage ? 'above' : 'at-or-below',
    statusLabel: aboveAverage ? 'Above AVG' : 'At or below AVG',
    note: `${count} other result${count === 1 ? '' : 's'}`,
  };
}

function getDisplayPercentile(
  state: Extract<DailyNineAtBatComparisonState, { status: 'success' }>,
): string | null {
  if (state.rulesetVersion !== POINTS_V4_DAILY_RULESET_VERSION || state.scoreHistogram === undefined) return null;
  const rate = getDailyNineInclusiveAtBatPercentile({
    rulesetVersion: state.rulesetVersion,
    resolvedAtBatCount: state.resolvedAtBatCount,
    scoreHistogram: state.scoreHistogram,
  }, state.ownPoints);
  return rate === null ? null : formatDailyNinePercentileOrdinal(Math.round(rate * 100));
}
