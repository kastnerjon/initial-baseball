import { isOfficialDailyOccurrenceId, validateIssuedDailyCalendarDate } from '@initial-baseball/daily/official-edition-identity';
import { isOriginalPrimaryPuzzleId, originalPrimaryReplayPath } from './originalPrimaryReplayIdentity';

export const MAX_FEATURED_LINEUPS = 12;
export type FeaturedLineupReference = Readonly<{
  kind: 'named' | 'original-primary';
  puzzleId: string;
  puzzleDate: string;
}>;
export type FeaturedLineupTile = FeaturedLineupReference & Readonly<{
  title: string;
  href: string;
  practice: boolean;
}>;

export function parseFeaturedLineupReference(value: unknown): FeaturedLineupReference | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const { kind, puzzleId, puzzleDate } = row;
  if (typeof puzzleDate !== 'string' || typeof puzzleId !== 'string') return null;
  try { validateIssuedDailyCalendarDate(puzzleDate); } catch { return null; }
  if (kind === 'named' && puzzleId.startsWith('daily-ed-v1-')
      && isOfficialDailyOccurrenceId(puzzleId.slice('daily-ed-v1-'.length))) return { kind, puzzleId, puzzleDate };
  if (kind === 'original-primary' && isOriginalPrimaryPuzzleId(puzzleDate, puzzleId)) return { kind, puzzleId, puzzleDate };
  return null;
}

export function featuredLineupPath(ref: FeaturedLineupReference): string {
  return ref.kind === 'original-primary' ? originalPrimaryReplayPath(ref.puzzleDate, ref.puzzleId)
    : '/daily/editions/' + encodeURIComponent(ref.puzzleId) + '?date=' + encodeURIComponent(ref.puzzleDate);
}

/** A malformed stored target cannot hide the other independently eligible targets. */
export function readFeaturedReferences(value: unknown): FeaturedLineupReference[] {
  if (!Array.isArray(value) || value.length > MAX_FEATURED_LINEUPS) throw new Error('Invalid featured selection.');
  const seen = new Set<string>();
  return value.flatMap(entry => {
    const ref = parseFeaturedLineupReference(entry);
    if (!ref || Object.keys(entry).length !== 3 || seen.has(ref.puzzleId)) return [];
    seen.add(ref.puzzleId);
    return [ref];
  });
}

/** Client trust boundary: only exact same-origin destinations; no arbitrary links. */
export function readFeaturedTiles(value: unknown): FeaturedLineupTile[] {
  if (!Array.isArray(value) || value.length > MAX_FEATURED_LINEUPS) return [];
  const seen = new Set<string>();
  return value.flatMap(entry => {
    const ref = parseFeaturedLineupReference(entry);
    if (!ref || seen.has(ref.puzzleId) || entry.href !== featuredLineupPath(ref)
      || typeof entry.title !== 'string' || entry.title.length === 0 || entry.title.length > 160
      || typeof entry.practice !== 'boolean' || (ref.kind === 'original-primary' && entry.practice)) return [];
    seen.add(ref.puzzleId);
    return [{ ...ref, title: entry.title, href: entry.href, practice: entry.practice }];
  });
}

export function isFeaturedLineupTickerEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.FEATURED_LINEUP_TICKER_ENABLED === 'true';
}
