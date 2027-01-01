/** Public presentation constant. Keep this module dependency-free for browser consumers. */
export const MAIN_LINEUP_TITLE = 'Daily Nine (All Eras)';

/** Only the public label changes. Historical records retain their original names. */
export function primaryLineupTitle(date: string): string {
  return date >= '2027-01-04' ? 'All Eras' : MAIN_LINEUP_TITLE;
}
