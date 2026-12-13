import type { JSX } from 'react';
import { isDailyPointsRulesetVersion, POINTS_V4_DAILY_RULESET_VERSION, type DailyShareResult } from '@initial-baseball/shared';
import { PitchResultList } from './PitchResultList';
import { DailyShareCard } from './DailyShareCard';
import { DailyNineLeaderboard, type DailyNineLeaderboardProps } from './DailyNineLeaderboard';
import { formatDailyScorecardPoints, type DailyScorecardAnswers, type DailyScorecardPoints } from '../dailyScorecard';
import type { DailyNineCompletedComparisonState } from '../useDailyNineCompletedComparison';
import type { DailyNineScorecardComparisons } from '../useDailyNineScorecardComparisons';
import { createDailyNineScorecardShareText } from '../dailyNineScorecardComparisonPresentation';
import { DailyNineCompletedComparison } from './DailyNineCompletedComparison';
import { ScoreLine } from './ScoreLine';
import { DailyNineScoreDistributionCharts } from './DailyNineScoreDistributionCharts';
import { ResultsDisclosure } from './ResultsDisclosure';
import { InningScoreboard, type InningScoreboardProps } from './InningScoreboard';
import { isYourNineEnabled } from '../dailyNineYourNineLayout';

type GameCompleteViewProps = {
  shareResult: DailyShareResult;
  shareText: string;
  scorecardAnswers?: DailyScorecardAnswers;
  atBatPoints?: DailyScorecardPoints;
  comparison?: DailyNineCompletedComparisonState;
  atBatComparisons?: DailyNineScorecardComparisons;
  inningScoreboard?: InningScoreboardProps;
  onResetToday?: () => void;
  practiceOnly?: boolean;
  leaderboard?: DailyNineLeaderboardProps | undefined;
};

export function GameCompleteView({
  shareResult,
  shareText,
  scorecardAnswers = {},
  atBatPoints = {},
  comparison = { status: 'idle' },
  atBatComparisons = {},
  inningScoreboard,
  onResetToday,
  leaderboard,
  practiceOnly = false,
}: GameCompleteViewProps): JSX.Element {
  const isPointsGame = isDailyPointsRulesetVersion(shareResult.rulesetVersion);
  const performanceLayout = isYourNineEnabled(shareResult.rulesetVersion);
  const shareCardText = isPointsGame && !practiceOnly
    ? createDailyNineScorecardShareText(
        shareText,
        shareResult.points.points,
        comparison,
        shareResult.pitchLines,
        atBatPoints,
        atBatComparisons,
        shareResult.rulesetVersion,
      )
    : shareText;

  const scoreSummary = practiceOnly
    ? <section className="completed-comparison" aria-label="Practice final score">
        <span>Final Score</span>
        <strong>{formatDailyScorecardPoints(shareResult.points.points)} PTS</strong>
      </section>
    : <DailyNineCompletedComparison points={shareResult.points.points}
        state={comparison} currentPointsV4={performanceLayout} />;

  return (
    <div className="game-shell">
      {performanceLayout ? (
        <ResultsDisclosure title="Summary">
          <section className="complete-card complete-card-daily">
            <h2>{'Daily #' + shareResult.puzzleNumber}</h2>
            {scoreSummary}
          </section>
        </ResultsDisclosure>
      ) : (
        <section className={isPointsGame ? 'complete-card complete-card-daily' : 'complete-card'}>
          <h2>{isPointsGame ? 'Daily #' + shareResult.puzzleNumber : 'Game Complete'}</h2>
          {isPointsGame ? (
            scoreSummary
          ) : (
            <ScoreLine summary={shareResult.summary} />
          )}
        </section>
      )}
      {!performanceLayout && inningScoreboard !== undefined ? <InningScoreboard {...inningScoreboard} /> : null}
      <PitchResultList
        practiceOnly={practiceOnly}
        answers={scorecardAnswers}
        {...(performanceLayout ? {
          performanceLayout,
          puzzleNumber: shareResult.puzzleNumber,
          totalAtBats: shareResult.points.totalAtBats,
        } : {})}
        {...(isPointsGame ? {
          points: atBatPoints,
          totalPoints: shareResult.points.points,
          completedComparison: comparison,
        } : {})}
        comparisons={atBatComparisons}
        pitchLines={shareResult.pitchLines}
        title={isPointsGame ? 'Scoreboard' : 'At-bat Results'}
        emptyLabel="No at-bat results were recorded."
      />
      {leaderboard === undefined || practiceOnly ? null : (
        <ResultsDisclosure title="Top 10">
          <DailyNineLeaderboard key={leaderboard.puzzle.id} {...leaderboard} showHeading={false} />
        </ResultsDisclosure>
      )}
      {shareResult.rulesetVersion === POINTS_V4_DAILY_RULESET_VERSION && !practiceOnly ? (
        <DailyNineScoreDistributionCharts
          points={atBatPoints} comparisons={atBatComparisons}
          completedComparison={comparison}
          initials={shareResult.pitchLines.map(line => line.initials)}
        />
      ) : null}
      <DailyShareCard shareText={shareCardText} />
      {onResetToday !== undefined ? (
        <DailyLocalRecovery onReset={onResetToday} />
      ) : null}
    </div>
  );
}

export function DailyLocalRecovery({ onReset }: { onReset: () => void }): JSX.Element {
  return (
    <details>
      <summary>Game recovery</summary>
      <p>Resetting clears this lineup’s saved progress on this device.</p>
      <button type="button" className="reset-local-result-button" onClick={onReset}>
        Reset local game
      </button>
    </details>
  );
}

export function DailyActiveHintsRecovery({ pending, error, onReset }: {
  pending: boolean;
  error: string | null;
  onReset: () => void;
}): JSX.Element {
  return (
    <div className="game-shell">
      <section className="at-bat-card" aria-live="polite">
        <p>{pending ? 'Restoring today’s at-bat…' : error ?? 'The saved at-bat could not be restored.'}</p>
        {!pending && (
          <button type="button" className="button-secondary" onClick={onReset}>
            Reset today’s game
          </button>
        )}
      </section>
    </div>
  );
}
