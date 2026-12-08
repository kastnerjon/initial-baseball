import { isOfficialDailyOccurrenceId, validateIssuedDailyCalendarDate } from '@initial-baseball/daily/official-edition-identity';
import { isOriginalPrimaryPuzzleId } from './originalPrimaryReplayIdentity';
export type DailyResultSelection = Readonly<{ puzzleId: string; puzzleDate: string; puzzleNumber: number }>;
/** Local display-only navigation; never a score or admission credential. */
export function dailyResultPath(identity: DailyResultSelection): string {
  const query = new URLSearchParams({ dailyPuzzleId: identity.puzzleId, date: identity.puzzleDate,
    puzzleNumber: String(identity.puzzleNumber) });
  return '/results?' + query.toString();
}
export function readDailyResultSelection(query: URLSearchParams): DailyResultSelection | null {
  const puzzleId = query.get('dailyPuzzleId'), puzzleDate = query.get('date'), number = query.get('puzzleNumber');
  if (!puzzleId || !puzzleDate || !number || !/^[1-9][0-9]{0,14}$/.test(number)
    || ['dailyPuzzleId', 'date', 'puzzleNumber'].some(key => query.getAll(key).length !== 1)
    || query.has('archivePuzzleId')) return null;
  try { validateIssuedDailyCalendarDate(puzzleDate); } catch { return null; }
  if (!(puzzleId === 'daily-' + puzzleDate
    || (puzzleId.startsWith('daily-ed-v1-') && isOfficialDailyOccurrenceId(puzzleId.slice('daily-ed-v1-'.length)))
    || isOriginalPrimaryPuzzleId(puzzleDate, puzzleId))) return null;
  const puzzleNumber = Number(number);
  return Number.isSafeInteger(puzzleNumber) ? { puzzleId, puzzleDate, puzzleNumber } : null;
}
