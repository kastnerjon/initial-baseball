/** A date-labelled main link must retain its Pacific date across midnight. */
export function datedMainPath(date: string): string {
  return '/daily/main/' + encodeURIComponent(date);
}
