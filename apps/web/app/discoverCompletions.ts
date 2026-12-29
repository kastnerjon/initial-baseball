import { ACCOUNT_ID, isAccountResultLineupId, resultRecord } from './accountGameResultsContract';
import type { DailyResultSelection } from './dailyResultNavigation';

export const DISCOVER_RESULT_LIMIT = 500;
export type DiscoverCompletions = {
  accountId: string;
  daily: DailyResultSelection[];
  custom: string[];
};

// Exact identities only. A browser shortcut is never proof of an account result.
export function validCompletions(value: unknown): value is DiscoverCompletions {
  return resultRecord(value) && typeof value.accountId === 'string' && ACCOUNT_ID.test(value.accountId)
    && Array.isArray(value.daily) && value.daily.length <= DISCOVER_RESULT_LIMIT
    && value.daily.every(game => resultRecord(game) && isAccountResultLineupId(game.puzzleId)
      && game.puzzleId.startsWith('daily-') && game.puzzleDate === game.puzzleId.slice(6,16)
      && typeof game.puzzleNumber === 'number' && Number.isSafeInteger(game.puzzleNumber) && game.puzzleNumber > 0)
    && Array.isArray(value.custom) && value.custom.length <= DISCOVER_RESULT_LIMIT
    && value.custom.every(id => isAccountResultLineupId(id) && id.startsWith('custom-lineup-v2-'));
}
