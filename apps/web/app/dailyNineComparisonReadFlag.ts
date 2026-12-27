import 'server-only';

export function isDailyNineComparisonReadApiEnabled(
  environment: Record<string, string | undefined> = process.env,
): boolean {
  const disabled = environment.DAILY_NINE_COMPARISON_READS_DISABLED;
  if (disabled === undefined) return true;
  return disabled.trim() === 'false';
}
