import { validateIssuedDailyCalendarDate } from '@initial-baseball/daily';

export const OFFICIAL_DISCOVER_START = '2026-12-06';
import { MAIN_LINEUP_TITLE } from './officialLineupDisplay';
export { MAIN_LINEUP_TITLE } from './officialLineupDisplay';
export type DiscoverOrder = 'newest' | 'oldest';
export type DiscoverFilter = Readonly<{ order: DiscoverOrder; title?: string; date?: string }>;
export type DiscoverCatalogFilter = DiscoverFilter & Readonly<{ includeToday: boolean }>;
export type DiscoverSlot = Readonly<{ puzzleDate: string; editionNumber: number }>;

export class DiscoverQueryError extends Error {
  readonly kind = 'invalid';
  constructor() { super('Invalid official lineup search.'); this.name = 'DiscoverQueryError'; }
}

/** A single visible search accepts literal title text or an exact calendar date. Existing q/date links retain their meaning. */
export function parseDiscoverFilter(query: Record<string, string | string[] | undefined>, referenceDate?: string): DiscoverFilter {
  const order = query.sort ?? 'newest';
  if (order !== 'newest' && order !== 'oldest') throw new DiscoverQueryError();
  if (query.search !== undefined && query.q !== undefined) throw new DiscoverQueryError();
  const rawTitle = query.search ?? query.q ?? '';
  if (typeof rawTitle !== 'string' || rawTitle.length > 80 || /[\u0000-\u001f\u007f]/.test(rawTitle)) {
    throw new DiscoverQueryError();
  }
  let title = rawTitle.trim();
  let date = query.date ?? '';
  if (query.search !== undefined && date === '' && title) {
    const short = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(title);
    if (short) {
      const year = short[3] ?? referenceDate?.slice(0, 4);
      if (year === undefined) throw new DiscoverQueryError();
      date = year + '-' + short[1]!.padStart(2, '0') + '-' + short[2]!.padStart(2, '0');
      title = '';
    } else if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(title)) {
      date = title;
      title = '';
    }
  }
  if (typeof date !== 'string') throw new DiscoverQueryError();
  if (date !== '') {
    try { validateIssuedDailyCalendarDate(date); }
    catch { throw new DiscoverQueryError(); }
  }
  return { order, ...(title ? { title } : {}), ...(date ? { date } : {}) };
}

/** Bound parameter for PostgREST imatch; never interpolate text into .or(). */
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

export function discoverPath(filter: DiscoverFilter, after?: DiscoverSlot, all = false): string {
  const query = new URLSearchParams();
  if (all) query.set('tab', 'all');
  if (filter.order !== 'newest') query.set('sort', filter.order);
  if (filter.title !== undefined) query.set('q', filter.title);
  if (filter.date !== undefined) query.set('date', filter.date);
  if (after !== undefined) {
    query.set('afterDate', after.puzzleDate);
    query.set('afterEdition', String(after.editionNumber));
  }
  return query.size ? '/archive?' + query.toString() : '/archive';
}
