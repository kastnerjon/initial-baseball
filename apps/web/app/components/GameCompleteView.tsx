import type { SignedCompletionDelivery } from '../signedGameCompletionOutbox';
import type { JSX } from 'react';
import { isDailyPointsRulesetVersion, type DailyShareResult } from '@initial-baseball/shared';
import { PitchResultList } from './PitchResultList';
import { PostgameHighlights } from './PostgameHighlights';
import { ResultShareSection } from './ResultShareSection';
import { DailyShareCard } from './DailyShareCard';
import { DailyNineLeaderboard, type DailyNineLeaderboardProps } from './DailyNineLeaderboard';
import { formatDailyScorecardPoints, type DailyScorecardAnswers, type DailyScorecardPoints } from '../dailyScorecard';
import type { DailyNineCompletedComparisonState } from '../useDailyNineCompletedComparison';
import type { DailyNineScorecardComparisons } from '../useDailyNineScorecardComparisons';
import { createDailyNineScorecardShareText } from '../dailyNineScorecardComparisonPresentation';
import { DailyNineCompletedComparison } from './DailyNineCompletedComparison';
import { ScoreLine } from './ScoreLine';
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
  practiceOnly?: boolean;
  deliveryStatus?: SignedCompletionDelivery;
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
  leaderboard,
  practiceOnly = false,
  deliveryStatus,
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
    <div className={performanceLayout ? 'game-shell game-shell-completed-refined' : 'game-shell'}>
      {performanceLayout ? (
        <section className="refined-results-summary" aria-label="Summary">
          <h2 className="your-nine-heading">Summary</h2>
          {scoreSummary}
        </section>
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
      {deliveryStatus && deliveryStatus !== 'saved' && (
        <p role="status">{deliveryStatus === 'private' ? 'Score saved to your history. This result is not competitive.'
          : deliveryStatus === 'pending' ? 'Score sync pending. Reconnect or sign back into the original account to retry.'
          : deliveryStatus === 'conflict' ? 'A different completion for this attempt is already queued.'
          : 'Score could not be saved yet. Keep this game open and try reconnecting.'}</p>
      )}
      {!performanceLayout && inningScoreboard !== undefined ? <InningScoreboard {...inningScoreboard} /> : null}
      <PitchResultList
        practiceOnly={practiceOnly}
        answers={scorecardAnswers}
        {...(performanceLayout ? {
          performanceLayout,
          completedRefined: true,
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
        <ResultsDisclosure title={performanceLayout ? 'Leaderboard' : 'Top 10'} defaultOpen={!performanceLayout}>
          <DailyNineLeaderboard key={leaderboard.puzzle.id} {...leaderboard} showHeading={performanceLayout} />
        </ResultsDisclosure>
      )}
      {performanceLayout ? (
        <ResultShareSection shareText={shareCardText} />
      ) : <DailyShareCard shareText={shareCardText} />}
      {performanceLayout && !practiceOnly && leaderboard && !leaderboard.officialEdition && !leaderboard.viewOnly &&
        <PostgameHighlights key={leaderboard.puzzle.id} day={leaderboard.puzzle.puzzleDate} />}
    </div>
  );
}

export function DailyActiveHintsRecovery({ pending, error, onReset, retryLabel = 'Reset today’s game' }: {
  pending: boolean;
  error: string | null;
  onReset: () => void;
  retryLabel?: string;
}): JSX.Element {
  return (
    <div className="game-shell">
      <section className="at-bat-card" aria-live="polite">
        <p>{pending ? 'Restoring today’s at-bat…' : error ?? 'The saved at-bat could not be restored.'}</p>
        {!pending && (
          <button type="button" className="button-secondary" onClick={onReset}>
            {retryLabel}
          </button>
        )}
      </section>
    </div>
  );
}
