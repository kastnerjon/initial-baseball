import type { DailyPublicPuzzle } from '@initial-baseball/shared';
import { getDailyModeStorage } from './dailyModeStorage';
import { getDailyStorageKey } from './dailyLocalStorage';
import { createDailyAtBatAttemptJournalStore } from './dailyAtBatAttemptJournal';
import { getDailyCompletedResultStorageKey } from './dailyCompletedResultClient';

type Port = Pick<Storage,'getItem'|'setItem'|'removeItem'>;

/** Existing local save, journal or outbox always stays on the legacy path.
 * No decoding, deletion, import, or conversion of an existing game's facts. */
export function originalPrimaryLegacyState(puzzle: DailyPublicPuzzle, storage: Port | null):
  'none' | 'legacy' | 'unknown' {
  if (!storage) return 'unknown';
  try {
    const mode=getDailyModeStorage('points-v4',storage,puzzle.id);
    if (!mode) return 'unknown';
    if (mode.getItem(getDailyStorageKey(puzzle.puzzleDate))!==null) return 'legacy';
    const journal=createDailyAtBatAttemptJournalStore({storage,createAttemptId:()=>null});
    if (journal.read({...puzzle,rulesetVersion:'points-v4'}).kind!=='missing') return 'legacy';
    if (storage.getItem(getDailyCompletedResultStorageKey({puzzleId:puzzle.id,
      puzzleDate:puzzle.puzzleDate,rulesetVersion:'points-v4'}))!==null) return 'legacy';
    return 'none';
  } catch { return 'unknown'; }
}
