import type { BrowserCompletedGame, BrowserCompletedGameHistory } from '../browserCompletedGameHistory';
import type { DailyResultSelection } from '../dailyResultNavigation';
import type { submitCompletedDailyResultIfNeeded } from '../dailyCompletedResultClient';
import type { isDailyResultCollectionEnabled } from '../dailyGameplayPersistenceAuthority';

export function matchesDailyResultSelection(game: BrowserCompletedGame, selection: DailyResultSelection): boolean {
  return game.mode === 'Daily' && game.rulesetVersion === 'points-v4'
    && game.puzzleId === selection.puzzleId && game.puzzleDate === selection.puzzleDate
    && game.puzzleNumber === selection.puzzleNumber;
}

/** Retry only the selected existing primary record; local display history never creates a submission. */
export async function retrySelectedDailyResult(history: BrowserCompletedGameHistory,
  selection: DailyResultSelection | null, dependencies: {
    submit: typeof submitCompletedDailyResultIfNeeded;
    eligible: typeof isDailyResultCollectionEnabled;
  }): Promise<boolean> {
  if (selection === null || history.status !== 'ready') return false;
  const game = history.games.find(candidate => candidate.submissionStatus === 'pending' && candidate.signedPrimary !== true
    && matchesDailyResultSelection(candidate, selection));
  if (!game || !dependencies.eligible(game.puzzleId)) return false;
  await dependencies.submit({ puzzle: { id: game.puzzleId, puzzleDate: game.puzzleDate, puzzleNumber: selection.puzzleNumber },
    rulesetVersion: 'points-v4', completedAtBats: [] }, { allowCreate: false });
  return true;
}
