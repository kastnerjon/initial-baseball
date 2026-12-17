import type { ExactSavedProgressIdentity } from './browserArchiveSavedProgress';

export type DiscoverMetrics = Readonly<{ plays: number; average: number | null }>;
export type DiscoverMetricsPage = Readonly<{
  currentIdentity?: ExactSavedProgressIdentity;
  byPuzzleId: Readonly<Record<string, DiscoverMetrics>>;
}>;
export type Difficulty = 'Easy' | 'Medium' | 'Hard';
export function discoverDifficulty(average: number | null | undefined): Difficulty | null {
  if (average == null || !Number.isFinite(average)) return null;
  return average < 12 ? 'Hard' : average < 25 ? 'Medium' : 'Easy';
}
export type DiscoverColumn = 'date' | 'title' | 'plays' | 'average' | 'difficulty' | 'result' | 'percentile';
export type DiscoverSort = Readonly<{ column: DiscoverColumn; ascending: boolean }>;
export type DiscoverSortRow = Readonly<Record<DiscoverColumn, string | number | null>>;
export function nextDiscoverSort(current: DiscoverSort, column: DiscoverColumn): DiscoverSort {
  return { column, ascending: current.column === column ? !current.ascending : column === 'title' || column === 'difficulty' };
}
const difficultyOrder: Record<Difficulty, number> = { Easy: 0, Medium: 1, Hard: 2 };
export function compareDiscoverRows(a: DiscoverSortRow, b: DiscoverSortRow, sort: DiscoverSort): number {
  const value = (row: DiscoverSortRow): string | number | null => {
    const v = row[sort.column];
    if (sort.column === 'difficulty' && typeof v === 'string') return difficultyOrder[v as Difficulty] ?? null;
    return v;
  };
  const av = value(a), bv = value(b);
  // Unknown scores, results and percentiles always go last, not ahead of zero.
  if (av === null) return bv === null ? 0 : 1;
  if (bv === null) return -1;
  const comparison = typeof av === 'number' && typeof bv === 'number'
    ? av - bv : String(av).localeCompare(String(bv), 'en', { numeric: true });
  return sort.ascending ? comparison : -comparison;
}
