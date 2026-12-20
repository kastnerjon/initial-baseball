'use client';

import { useEffect, useId, useState, type JSX } from 'react';
import { getDailyPointsRange } from '@initial-baseball/engine';
import { POINTS_V4_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import { createDailyNineCompletedComparisonPresentation } from '../dailyNineCompletedComparisonPresentation';
import type { DailyNineCompletedComparisonState } from '../useDailyNineCompletedComparison';
import { createDailyNineScorecardAtBatAverage, createDailyNineScorecardAtBatPercentile, type DailyNineScorecardRow } from '../dailyNineScorecardComparisonPresentation';
import { formatDailyScorecardPoints, type DailyScorecardAnswers, type DailyScorecardPoints } from '../dailyScorecard';
import type { DailyNineScorecardComparisons } from '../useDailyNineScorecardComparisons';
import { createDailyNineAtBatComparisonState } from '../dailyNineAtBatComparisonState';
import { createDailyNineAtBatDistributionPresentation } from '../dailyNineAtBatDistributionPresentation';
import { DailyNineAtBatDistribution } from './DailyNineAtBatDistribution';
import { CountIndicator } from './CountIndicator';
import { FinalScoreHistogram } from './FinalScoreHistogram';

const MAX_POINTS_PER_AT_BAT = getDailyPointsRange(POINTS_V4_DAILY_RULESET_VERSION, 1)?.maximumPoints ?? 0;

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
  /** Only the final results surface, not the in-game scorecard. */
  completedRefined?: boolean;
};

export function DailyNineYourNine(props: DailyNineYourNineProps): JSX.Element {
  const [revealPlayers, setRevealPlayers] = useState(false);
  const [expanded, setExpanded] = useState(props.currentAtBatNumber === undefined && !props.completedRefined);
  const bodyId = useId();
  const active = props.currentAtBatNumber !== undefined;
  const current = props.currentAtBatNumber ?? props.rows.at(-1)?.pitchNumber ?? 1;
  const currentAverage = props.practiceOnly || props.currentAtBatNumber == null
    ? null : createDailyNineScorecardAtBatAverage(props.comparisons[props.currentAtBatNumber]);
  const gameAverage = props.practiceOnly || props.completedComparison === undefined || props.completedComparison.status === 'idle'
    ? null : createDailyNineCompletedComparisonPresentation(props.completedComparison).average;
  return (
    <section className={active ? "your-nine your-nine-refined" : props.completedRefined ? "your-nine your-nine-completed" : "your-nine"} aria-label="Your Nine at-bat results">
      <h2 className="your-nine-header-heading">
      <button
        type="button"
        className="your-nine-header"
        aria-label={active ? `Scorecard, ${props.rows.length} of ${props.totalAtBats} completed, At bat ${current} of ${props.totalAtBats}, ${expanded ? "collapse" : "expand"}` : undefined}
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={() => setExpanded(current => !current)}
      >
        {active ? <span className="your-nine-at-bat">{`At bat ${current} of ${props.totalAtBats}`}</span> : props.completedRefined ? <span className="your-nine-heading">Your Nine</span> : <>
        <span className="your-nine-title-group">
          {props.puzzleNumber === undefined ? null : (
            <span className="your-nine-kicker">{`DAILY #${props.puzzleNumber}`}</span>
          )}
          <span className="your-nine-heading">Your Nine</span>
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
      {active && props.currentAtBatNumber !== null && props.strikeCount !== undefined && <CountIndicator label="Strikes" filledCount={props.strikeCount} total={3} />}
      <div id={bodyId} className="your-nine-body" hidden={!expanded}>
        {active && <div className="your-nine-expanded-summary">
          {props.puzzleNumber !== undefined && <span>{`DAILY #${props.puzzleNumber}`}</span>}
          <span>{`${props.rows.length} of ${props.totalAtBats} completed`}</span>
          {gameAverage !== null && <span>{`GAME AVG ${gameAverage}`}</span>}
          <strong>{formatDailyScorecardPoints(props.totalPoints)} PTS</strong>
        </div>}
        <div className="your-nine-controls">
          <label className="daily-nine-detail-reveal">
            <span>Reveal players</span>
            <input
              type="checkbox"
              role="switch"
              checked={revealPlayers}
              onChange={() => setRevealPlayers(current => !current)}
            />
          </label>
        </div>
        <DailyNineYourNineRows {...props} revealPlayers={revealPlayers} />
        {props.completedRefined && !active && !props.practiceOnly && props.completedComparison !== undefined
          ? <FinalScoreHistogram comparison={props.completedComparison} /> : null}
      </div>
    </section>
  );
}

type YourNineRowsProps = DailyNineYourNineProps & { revealPlayers: boolean; initialExpandedAtBat?: number | null };

export function DailyNineYourNineRows(props: YourNineRowsProps): JSX.Element {
  return props.completedRefined && props.currentAtBatNumber === undefined
    ? <CompletedBoxScore {...props} />
    : <InteractiveYourNineRows {...props} />;
}

function getRowComparison(row: DailyNineScorecardRow, points: DailyScorecardPoints, comparisons: DailyNineScorecardComparisons, practiceOnly: boolean) {
  const awardedPoints = points[row.pitchNumber];
  const comparison = practiceOnly ? undefined : comparisons[row.pitchNumber];
  const rawAverage = comparison?.status === 'success' && comparison.resolvedAtBatCount > 0
    ? comparison.averagePoints : null;
  const status = rawAverage === null || awardedPoints === undefined ? 'pending'
    : awardedPoints > rawAverage ? 'above' : 'at-or-below';
  const percentile = createDailyNineScorecardAtBatPercentile(awardedPoints, comparison) ?? '—';
  return { awardedPoints, comparison, status, percentile };
}

/** The postgame box score is a static table; only terminal rows may reveal names. */
function CompletedBoxScore({ rows, answers, points, comparisons, revealPlayers, practiceOnly = false }: YourNineRowsProps): JSX.Element {
  return (
    <table className="your-nine-stat-sheet" aria-label="Your Nine box score">
      <thead>
        <tr>
          <th scope="col">Player</th>
          <th scope="col">PTS</th>
          {!practiceOnly && <><th scope="col">AVG</th><th scope="col" aria-label="Percentile">PCT</th></>}
        </tr>
      </thead>
      <tbody>
        {rows.map(row => {
          const { status, percentile } = getRowComparison(row, points, comparisons, practiceOnly);
          const answer = revealPlayers ? answers[row.pitchNumber] : undefined;
          return (
            <tr key={row.pitchNumber} className={`your-nine-stat-row your-nine-row-${status}`}>
              <th scope="row" aria-label={`At-bat ${row.pitchNumber}: ${answer || row.initials}, ${row.outcome}`}>
                {answer ? <span className="your-nine-answer">{answer}</span> : row.initials}
              </th>
              <td className="your-nine-stat-points">{row.score}</td>
              {!practiceOnly && <>
                <td className="your-nine-stat-average">{row.average}</td>
                <td className="your-nine-beat">{percentile}</td>
              </>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function InteractiveYourNineRows({
  rows, answers, points, comparisons, totalAtBats, currentAtBatNumber, currentAtBatInitials, revealPlayers,
  practiceOnly = false,
  initialExpandedAtBat = null,
}: YourNineRowsProps): JSX.Element {
  const [expandedAtBat, setExpandedAtBat] = useState<number | null>(initialExpandedAtBat);
  const distributionId = useId();
  // A local-game reset must not reopen a previously selected row on replay.
  useEffect(() => {
    if (expandedAtBat !== null && !rows.some(row => row.pitchNumber === expandedAtBat)) {
      setExpandedAtBat(null);
    }
  }, [expandedAtBat, rows]);
  const remainingStart = Math.max(rows.length + 1, (currentAtBatNumber ?? 0) + 1);
  const remaining = Math.max(0, totalAtBats - remainingStart + 1);

  return (
    <div className="your-nine-list">
      {rows.map(row => {
        const { awardedPoints, comparison, status, percentile } = getRowComparison(row, points, comparisons, practiceOnly);
        const fill = awardedPoints === undefined || MAX_POINTS_PER_AT_BAT <= 0 ? 0
          : Math.min(100, Math.max(0, (awardedPoints / MAX_POINTS_PER_AT_BAT) * 100));
        const answer = revealPlayers ? answers[row.pitchNumber] : undefined;
        const expanded = !practiceOnly && expandedAtBat === row.pitchNumber;
        const accessibleAverage = row.average === '—' ? 'unavailable' : `${row.average} points`;
        const accessiblePercentile = percentile === '—' ? 'percentile unavailable' : `${percentile} percentile`;
        const panelId = `${distributionId}-distribution-${row.pitchNumber}`;
        const state = expanded
          ? createDailyNineAtBatComparisonState(comparison, awardedPoints ?? null)
          : null;
        const distribution = state?.status === 'success'
          ? createDailyNineAtBatDistributionPresentation(state)
          : null;

        return (
          <div key={row.pitchNumber} className={`your-nine-row your-nine-row-${status}${practiceOnly ? ' your-nine-row-practice' : ''}`}>
            <button
              type="button"
              className="your-nine-row-toggle"
              aria-expanded={practiceOnly ? undefined : expanded}
              aria-controls={practiceOnly ? undefined : expanded ? panelId : undefined}
              aria-label={practiceOnly
                ? `Practice at-bat ${row.pitchNumber}: ${row.initials}${answer ? ` - ${answer}` : ''}, ${row.outcome}, ${row.score} points`
                : `At-bat ${row.pitchNumber}: ${row.initials}${answer ? ` - ${answer}` : ''}, ${row.outcome}, ${row.score} points, average ${accessibleAverage}, ${accessiblePercentile}. ${expanded ? 'Hide' : 'Show'} score distribution`}
              disabled={practiceOnly}
              onClick={practiceOnly ? undefined
                : () => setExpandedAtBat(current => current === row.pitchNumber ? null : row.pitchNumber)}
            >
              <span className="your-nine-ab">{String(row.pitchNumber).padStart(2, '0')}</span>
              <span className="your-nine-row-main">
                <span className="your-nine-result-line">
                  <span className="your-nine-player">
                    <strong>{row.initials}</strong>
                    {answer === undefined ? null : (
                      <>
                        <span className="your-nine-answer-separator"> - </span>
                        <span className="your-nine-answer">{answer}</span>
                      </>
                    )}
                  </span>
                  <span className="your-nine-outcome">
                    <strong>{row.outcome}</strong>
                    <span>{`${row.score} PTS`}</span>
                  </span>
                </span>
                {practiceOnly ? null : <span className="your-nine-comparison">
                  <span className="your-nine-avg">{`AVG ${row.average}`}</span>
                  <span className="your-nine-track" aria-hidden="true">
                    <span className="your-nine-fill" style={{ width: `${fill}%` }} />
                  </span>
                  <strong className="your-nine-beat">{percentile === '—' ? 'Percentile —' : `${percentile} Percentile`}</strong>
                </span>}
              </span>
              {practiceOnly ? null : <span className="your-nine-expand-icon" aria-hidden="true">{expanded ? '−' : '+'}</span>}
            </button>
            {expanded ? (
              <div id={panelId} className="your-nine-distribution" role="region" aria-label={`At-bat ${row.pitchNumber} score distribution`}>
                {distribution === null ? (
                  <p className="your-nine-distribution-unavailable" role="status">
                    {state?.status === 'loading'
                      ? 'Loading score distribution…'
                      : state?.status === 'success' && state.resolvedAtBatCount === 0
                        ? 'Waiting for another player’s result.'
                        : 'Score distribution unavailable for this at-bat.'}
                  </p>
                ) : (
                  <DailyNineAtBatDistribution presentation={distribution} average={row.average} />
                )}
              </div>
            ) : null}
          </div>
        );
      })}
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
    </div>
  );
}
