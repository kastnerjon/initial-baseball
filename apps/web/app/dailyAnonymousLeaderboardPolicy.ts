/** A forward-only, server-configured Pacific puzzle-date cutover. No historical auto-import. */
export function automaticDailyLeaderboardCutover(
  puzzleDate: string,
  env: Record<string, string | undefined> = process.env,
): string | null {
  const cutoff = env.DAILY_ANONYMOUS_LEADERBOARD_FROM;
  if (!cutoff || !/^\d{4}-\d{2}-\d{2}$/.test(cutoff)) return null;
  const stamp = Date.parse(cutoff + 'T00:00:00Z');
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== cutoff) return null;
  return puzzleDate >= cutoff ? cutoff : null;
}
