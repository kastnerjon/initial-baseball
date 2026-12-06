import { validateIssuedDailyCalendarDate } from '@initial-baseball/daily';

export const OFFICIAL_DISCOVER_START = '2026-12-06';
export const MAIN_LINEUP_TITLE = 'Main lineup';
export type DiscoverOrder = 'newest' | 'oldest';
export type DiscoverFilter = Readonly<{ order: DiscoverOrder; title?: string; date?: string }>;
export type DiscoverCatalogFilter = DiscoverFilter & Readonly<{ includeToday: boolean }>;
export type DiscoverSlot = Readonly<{ puzzleDate: string; editionNumber: number }>;

export class DiscoverQueryError extends Error {
  readonly kind = 'invalid';
  constructor() { super('Invalid official lineup search.'); this.name = 'DiscoverQueryError'; }
}

export function parseDiscoverFilter(query: Record<string, string | string[] | undefined>): DiscoverFilter {
  const order = query.sort ?? 'newest';
  if (order !== 'newest' && order !== 'oldest') throw new DiscoverQueryError();
  const rawTitle = query.q ?? '';
  if (typeof rawTitle !== 'string' || rawTitle.length > 80 || /[\u0000-\u001f\u007f]/.test(rawTitle)) {
    throw new DiscoverQueryError();
  }
  const title = rawTitle.trim();
  const date = query.date ?? '';
  if (typeof date !== 'string') throw new DiscoverQueryError();
  if (date !== '') {
    try { validateIssuedDailyCalendarDate(date); }
    catch { throw new DiscoverQueryError(); }
  }
  return { order, ...(title ? { title } : {}), ...(date ? { date } : {}) };
}

/** Literal case-insensitive substring, not user-supplied regex or .or() syntax. */
export function discoverTitlePattern(title: string): string {
  return title.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}

export function discoverMainMatches(filter: DiscoverFilter, date: string): boolean {
  return date >= OFFICIAL_DISCOVER_START && (filter.date === undefined || filter.date === date)
    && (filter.title === undefined || MAIN_LINEUP_TITLE.toLowerCase().includes(filter.title.toLowerCase()));
}

export function compareDiscoverSlots(a: DiscoverSlot, b: DiscoverSlot, order: DiscoverOrder): number {
  return (order === 'oldest' ? a.puzzleDate.localeCompare(b.puzzleDate)
    : b.puzzleDate.localeCompare(a.puzzleDate)) || a.editionNumber - b.editionNumber;
}

export function discoverPath(filter: DiscoverFilter, after?: DiscoverSlot): string {
  const query = new URLSearchParams();
  if (filter.order !== 'newest') query.set('sort', filter.order);
  if (filter.title !== undefined) query.set('q', filter.title);
  if (filter.date !== undefined) query.set('date', filter.date);
  if (after !== undefined) {
    query.set('afterDate', after.puzzleDate);
    query.set('afterEdition', String(after.editionNumber));
  }
  return query.size ? '/archive?' + query.toString() : '/archive';
}
