/** Public presentation constant. Keep this module dependency-free for browser consumers. */
export const MAIN_LINEUP_TITLE = 'Daily Nine (All Eras)';

const ALL_ERAS_FROM = '2027-01-04';

/** Preserve each surface's existing label for older primaries. Never infer an edition from a name. */
export function primaryLineupTitle(date: string, historical = MAIN_LINEUP_TITLE): string {
  return date >= ALL_ERAS_FROM ? 'All Eras' : historical;
}

/** Format the publication day itself, independent of the device's local date and time zone. */
export function officialLineupDate(date: string): string {
  const [year, month, day] = date.split('-');
  if (date < ALL_ERAS_FROM) return Number(month) + '/' + Number(day) + '/' + year;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(date + 'T00:00:00Z'));
}

/** The caller supplies the admitted puzzle and kind. The URL stays with its route. */
export function officialShareHeading(
  puzzle: { puzzleDate: string; puzzleNumber: number },
  source: 'primary' | { title: string | undefined; practice?: boolean },
): string {
  const title = source === 'primary'
    ? primaryLineupTitle(puzzle.puzzleDate, 'Daily Nine #' + puzzle.puzzleNumber)
    : source.title || 'Official lineup';
  const practice = source !== 'primary' && source.practice ? ' · Practice' : '';
  return title + ' · ' + officialLineupDate(puzzle.puzzleDate) + practice;
}
