type Environment = Record<string, string | undefined>;

function configuredCutover(env: Environment): string | null {
  const cutoff = env.DAILY_ANONYMOUS_LEADERBOARD_FROM;
  if (!cutoff || !/^\d{4}-\d{2}-\d{2}$/.test(cutoff)) return null;
  const stamp = Date.parse(cutoff + 'T00:00:00Z');
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === cutoff ? cutoff : null;
}

/** A read rollback must never reopen legacy name admission for activated dates.
 * Keep the cutover fixed; if it is missing/invalid during rollback, pause all naming. */
export function dailyLeaderboardNamingPaused(puzzleDate: string, env: Environment = process.env): boolean {
  if (env.DAILY_ANONYMOUS_LEADERBOARD_READ_ROLLBACK !== 'true') return false;
  const cutoff = configuredCutover(env);
  return cutoff === null || puzzleDate >= cutoff;
}

/** Forward-only server-configured Pacific puzzle-date cutover. No historical auto-import. */
export function automaticDailyLeaderboardCutover(puzzleDate: string, env: Environment = process.env): string | null {
  if (dailyLeaderboardNamingPaused(puzzleDate, env)) return null;
  const cutoff = configuredCutover(env);
  return cutoff !== null && puzzleDate >= cutoff ? cutoff : null;
}
