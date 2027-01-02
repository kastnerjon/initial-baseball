// Date syntax only. Public server reads still validate the calendar and release.
export function numericDiscoverDate(text: string, year?: string): string | undefined | null {
  const short = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(text);
  if (short) {
    if (!short[3] && !year) return null;
    return (short[3] ?? year) + '-' + short[1]!.padStart(2,'0') + '-' + short[2]!.padStart(2,'0');
  }
  return /^\d{4}-\d{1,2}-\d{1,2}$/.test(text) ? text : undefined;
}
