'use client';

import { scoreBars } from '../atBatBars';
import { useId, useState, type JSX } from 'react';
import { createDailyNineCompletedComparisonPresentation } from '../dailyNineCompletedComparisonPresentation';
import type { DailyNineCompletedComparisonState } from '../useDailyNineCompletedComparison';
import { createDailyNineScorecardAtBatAverage, createDailyNineScorecardAtBatPercentile, type DailyNineScorecardRow } from '../dailyNineScorecardComparisonPresentation';
import { formatDailyScorecardPoints, type DailyScorecardAnswers, type DailyScorecardPoints } from '../dailyScorecard';
import type { DailyNineScorecardComparisons } from '../useDailyNineScorecardComparisons';
import { createDailyNineAtBatComparisonState } from '../dailyNineAtBatComparisonState';
import { createDailyNineAtBatDistributionPresentation } from '../dailyNineAtBatDistributionPresentation';
import { CountIndicator } from './CountIndicator';
import { FinalScoreHistogram } from './FinalScoreHistogram';
import { CompletedBoxScore, type CompletedBoxScoreRow } from './CompletedBoxScore';

export type DailyNineYourNineProps = {
  rows: DailyNineScorecardRow[];
  answers: DailyScorecardAnswers;
  points: DailyScorecardPoints;
  comparisons: DailyNineScorecardComparisons;
  totalPoints: number;
  puzzleNumber?: number;
  totalAtBats: number;
  completedComparison?: DailyNineCompletedComparisonState;
  practiceOnly?: boolean;
  currentAtBatNumber?: number | null;
  currentAtBatInitials?: string;
  strikeCount?: number;
  strikeLimit?: number;
  heading?: string;
  /** Only the final results surface, not the in-game scorecard. */
  completedRefined?: boolean;
};

export function DailyNineYourNine(props: DailyNineYourNineProps): JSX.Element {
  const [revealPlayers, setRevealPlayers] = useState(false);
  const [expanded, setExpanded] = useState(props.currentAtBatNumber === undefined && !props.completedRefined);
  const bodyId = useId();
  const active = props.currentAtBatNumber !== undefined;
  const finished = !active && props.completedRefined;
  const heading = finished ? 'Your results' : props.heading ?? 'Your Nine';
  const current = props.currentAtBatNumber ?? props.rows.at(-1)?.pitchNumber ?? 1;
  const currentAverage = props.practiceOnly || props.currentAtBatNumber == null
    ? null : createDailyNineScorecardAtBatAverage(props.comparisons[props.currentAtBatNumber]);
  const gameAverage = props.practiceOnly || props.completedComparison === undefined || props.completedComparison.status === 'idle'
    ? null : createDailyNineCompletedComparisonPresentation(props.completedComparison).average;
  return (
    <section className={active ? "your-nine your-nine-refined" : props.completedRefined ? "your-nine your-nine-completed" : "your-nine"} aria-label={finished ? heading : heading + ' at-bat results'}>
      <h2 className="your-nine-header-heading">
      <button
        type="button"
        className="your-nine-header"
        aria-label={active ? `Scorecard, ${props.rows.length} of ${props.totalAtBats} completed, At bat ${current} of ${props.totalAtBats}, ${expanded ? "collapse" : "expand"}` : undefined}
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={() => setExpanded(current => !current)}
      >
        {active ? <span className="your-nine-at-bat">{`At bat ${current} of ${props.totalAtBats}`}</span> : finished ? <span className="your-nine-heading">{heading}</span> : <>
        <span className="your-nine-title-group">
          {props.puzzleNumber === undefined ? null : (
            <span className="your-nine-kicker">{`DAILY #${props.puzzleNumber}`}</span>
          )}
          <span className="your-nine-heading">{heading}</span>
          <span className="your-nine-progress">
            {`${props.rows.length} of ${props.totalAtBats} completed`}
          </span>
        </span>
        <span className="your-nine-total">
          <strong>{formatDailyScorecardPoints(props.totalPoints)} <span>PTS</span></strong>
        </span>
        </>}
        <span className="your-nine-disclosure-icon" aria-hidden="true">{active ? (expanded ? "⌃" : "⌄") : (expanded ? "−" : "+")}</span>
      </button>
      </h2>
      {active && props.currentAtBatNumber !== null && !props.practiceOnly && <span className="your-nine-current-average" aria-label={`Current at-bat average: ${currentAverage === null ? 'unavailable' : currentAverage + ' points'}`}>AVG <strong>{currentAverage ?? '—'}</strong></span>}
      {active && props.currentAtBatNumber !== null && props.strikeCount !== undefined && <CountIndicator label="Strikes" filledCount={props.strikeCount} total={props.strikeLimit ?? 3} />}
      <div id={bodyId} className="your-nine-body" hidden={!expanded}>
        {active && <div className="your-nine-expanded-summary">
          {props.puzzleNumber !== undefined && <span>{`DAILY #${props.puzzleNumber}`}</span>}
          <span>{`${props.rows.length} of ${props.totalAtBats} completed`}</span>
          {gameAverage !== null && <span>{`GAME AVG ${gameAverage}`}</span>}
          <strong>{formatDailyScorecardPoints(props.totalPoints)} PTS</strong>
        </div>}
        {(!props.heading || Object.keys(props.answers).length > 0) && <div className="your-nine-controls">
          <label className="daily-nine-detail-reveal">
            <span>Reveal players</span>
            <input
              type="checkbox"
              role="switch"
              checked={revealPlayers}
              onChange={() => setRevealPlayers(current => !current)}
            />
          </label>
        </div>}
        <DailyNineYourNineRows {...props} revealPlayers={revealPlayers} />
        {finished && !props.practiceOnly && props.completedComparison !== undefined
          ? <FinalScoreHistogram comparison={props.completedComparison} totalAtBats={props.totalAtBats} /> : null}
      </div>
    </section>
  );
}

type YourNineRowsProps = DailyNineYourNineProps & { revealPlayers: boolean; initialExpandedAtBat?: number | null };

export function DailyNineYourNineRows(props: YourNineRowsProps): JSX.Element {
  const { rows, totalAtBats, currentAtBatNumber, currentAtBatInitials, practiceOnly = false } = props;
  const finished = props.completedRefined && currentAtBatNumber === undefined;
  const remainingStart = Math.max(rows.length + 1, (currentAtBatNumber ?? 0) + 1);
  const remaining = Math.max(0, totalAtBats - remainingStart + 1);
  return (
    <>
      {rows.length > 0 && <CompletedBoxScore
        rows={createCompletedBoxScoreRows(props)}
        practiceOnly={practiceOnly}
        initialExpandedAtBat={finished || practiceOnly ? null : props.initialExpandedAtBat ?? null}
      />}
      {!finished && <>
        {currentAtBatNumber !== undefined && currentAtBatNumber !== null ? (
          <div className="your-nine-active" aria-current="step">
            <span className="your-nine-ab">{String(currentAtBatNumber).padStart(2, '0')}</span>
            <strong>{currentAtBatInitials ?? 'Now batting'}</strong>
            <span>NOW BATTING</span>
          </div>
        ) : null}
        {remaining > 0 ? (
          <p className="your-nine-upcoming">
            <span>{`${String(remainingStart).padStart(2, '0')}${remaining > 1 ? `–${String(totalAtBats).padStart(2, '0')}` : ''}`}</span>
            <span>Upcoming</span>
          </p>
        ) : null}
      </>}
    </>
  );
}

function getRowComparison(row: DailyNineScorecardRow, points: DailyScorecardPoints, comparisons: DailyNineScorecardComparisons, practiceOnly: boolean) {
  const awardedPoints = points[row.pitchNumber];
  const comparison = practiceOnly ? undefined : comparisons[row.pitchNumber];
  const rawAverage = comparison?.status === 'success' && comparison.resolvedAtBatCount > 0
    ? comparison.averagePoints : null;
  const status: CompletedBoxScoreRow['status'] = rawAverage === null || awardedPoints === undefined ? 'pending'
    : awardedPoints > rawAverage ? 'above' : 'at-or-below';
  const percentile = createDailyNineScorecardAtBatPercentile(awardedPoints, comparison) ?? '—';
  return { awardedPoints, comparison, status, percentile };
}

function liveDetail(comparison: DailyNineScorecardComparisons[number] | undefined, points: number | undefined) {
  const state = createDailyNineAtBatComparisonState(comparison, points ?? null);
  if (state.status === 'loading') return 'Loading score distribution…';
  if (state.status === 'success') {
    if (state.resolvedAtBatCount === 0) return 'Waiting for another player’s result.';
    const chart = createDailyNineAtBatDistributionPresentation(state);
    if (chart) return chart;
  }
  return 'Score distribution unavailable for this at-bat.';
}

/** Keep name authorization and comparison suppression outside the renderer. */
function createCompletedBoxScoreRows(props: YourNineRowsProps): CompletedBoxScoreRow[] {
  const { rows, answers, points, comparisons, revealPlayers, practiceOnly = false } = props;
  const live = !props.completedRefined || props.currentAtBatNumber !== undefined;
  return rows.map(row => {
    const { status, percentile, comparison, awardedPoints } = getRowComparison(row, points, comparisons, practiceOnly);
    const answer = revealPlayers ? answers[row.pitchNumber] : undefined;
    const player = answer || row.initials;
    const identity = `At-bat ${row.pitchNumber}: ${player}, ${row.outcome}`;
    const average = row.average === '—' ? 'unavailable' : row.average + ' points';
    const rank = percentile === '—' ? 'percentile unavailable' : percentile + ' percentile';
    return {
      pitchNumber: row.pitchNumber,
      player,
      revealed: Boolean(answer),
      accessibleLabel: !live ? identity : practiceOnly
        ? `Practice at-bat ${row.pitchNumber}: ${player}, ${row.outcome}, ${row.score} points`
        : `${identity}, ${row.score} points, average ${average}, ${rank}`,
      score: row.score,
      status,
      ...(live && !practiceOnly ? { liveDetail: liveDetail(comparison, awardedPoints) } : {
        distribution: comparison?.status === 'success' && comparison.rulesetVersion === 'points-v4' && awardedPoints !== undefined
          ? scoreBars(comparison.scoreHistogram, comparison.resolvedAtBatCount, awardedPoints) : null,
      }),
      comparison: practiceOnly ? null : { average: row.average, percentile },
    };
  });
}
