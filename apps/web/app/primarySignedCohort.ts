import { isOriginalPrimaryPuzzleId } from './originalPrimaryReplayIdentity';

type Scope = { puzzleId: string; puzzleDate: string; rulesetVersion: string };
export function primarySignedCutover(env: Record<string, string | undefined> = process.env): string | null {
  const date = env.PRIMARY_DAILY_SIGNED_FROM;
  if (!date) return null;
  const stamp = Date.parse(date + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(stamp)
    || new Date(stamp).toISOString().slice(0, 10) !== date) throw new Error('Signed game policy unavailable.');
  return date;
}
/** Same prospective scope for server-rendered clients and request dispatch. */
export function isPrimarySignedCohort(scope: Scope, cutoff = primarySignedCutover()): boolean {
  return cutoff !== null && scope.puzzleDate >= cutoff && scope.rulesetVersion === 'points-v4'
    && isOriginalPrimaryPuzzleId(scope.puzzleDate, scope.puzzleId);
}
