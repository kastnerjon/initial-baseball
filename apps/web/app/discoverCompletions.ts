import { ACCOUNT_ID, isAccountResultLineupId, resultRecord } from './accountGameResultsContract';
import type { DailyResultSelection } from './dailyResultNavigation';
import type { LibraryGame } from './gameLibrary';

export const DISCOVER_RESULT_LIMIT = 500;
export type AccountProgress = LibraryGame & { state: 'active' };
// First complete Pacific day after account checkpoints went live (#844).
// Earlier signed starts can be confined to another device.
export const FIRST_SYNCED_DAILY = '2027-01-01';
export type UnplayedEvidence = {
  saveScope: string;
  startedDaily: string[] | null;
  availableCustom: string[] | null;
};

function validEvidence(value: unknown) {
  const ids = (list: unknown, prefix: string, limit: number) => list === null ||
    (Array.isArray(list) && list.length <= limit && new Set(list).size === list.length
      && list.every(id => isAccountResultLineupId(id) && id.startsWith(prefix)));
  return resultRecord(value) && typeof value.saveScope === 'string' && /^[a-f0-9]{64}$/.test(value.saveScope)
    && ids(value.startedDaily, 'daily-', DISCOVER_RESULT_LIMIT)
    && ids(value.availableCustom, 'custom-lineup-v2-', 50);
}

export type DiscoverCompletions = {
  unplayed?: UnplayedEvidence;
  accountId: string;
  daily: DailyResultSelection[];
  custom: string[];
  // Absent when disabled, null when unavailable. Only [] confirms no active games.
  active?: AccountProgress[] | null;
};

function validProgress(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (!Array.isArray(value) || value.length > 2 * DISCOVER_RESULT_LIMIT) return false;
  const seen = new Set<string>();
  for (const item of value) {
    if (!resultRecord(item) || Object.keys(item).length !== 6 || item.state !== 'active'
      || !isAccountResultLineupId(item.id) || seen.has(item.id)
      || typeof item.title !== 'string' || !item.title.trim() || item.title.length > 160
      || typeof item.at !== 'number' || !Number.isSafeInteger(item.at) || item.at < 1
      || typeof item.total !== 'number' || !Number.isSafeInteger(item.total) || item.at > item.total
      || (item.id.startsWith('daily-') ? item.date !== item.id.slice(6,16) || item.total !== 9
        : item.date !== null || item.total > 10)) return false;
    seen.add(item.id);
  }
  return true;
}

// Exact identities only. A browser shortcut is never proof of an account result.
export function validCompletions(value: unknown): value is DiscoverCompletions {
  return resultRecord(value) && typeof value.accountId === 'string' && ACCOUNT_ID.test(value.accountId)
    && Array.isArray(value.daily) && value.daily.length <= DISCOVER_RESULT_LIMIT
    && value.daily.every(game => resultRecord(game) && isAccountResultLineupId(game.puzzleId)
      && game.puzzleId.startsWith('daily-') && game.puzzleDate === game.puzzleId.slice(6,16)
      && typeof game.puzzleNumber === 'number' && Number.isSafeInteger(game.puzzleNumber) && game.puzzleNumber > 0)
    && Array.isArray(value.custom) && value.custom.length <= DISCOVER_RESULT_LIMIT
    && value.custom.every(id => isAccountResultLineupId(id) && id.startsWith('custom-lineup-v2-'))
    && validProgress(value.active) && (value.unplayed === undefined || validEvidence(value.unplayed));
}
