import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
import { DiscoverSearchControls, discoverSearchUrl } from './DiscoverSearchControls';
import { OfficialDiscoverRows, officialDiscoverStatus, type OfficialDiscoverRow } from './OfficialDiscoverRows';
import { parseDiscoverFilter, discoverPath } from '../officialDiscoverQuery';
import type { BrowserCompletedGameHistory } from '../browserCompletedGameHistory';

const date = '2026-12-06', id = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
const row: OfficialDiscoverRow = { date, href: '/daily/editions/' + id + '?date=' + date,
  title: '1970s All-Stars', status: 'Scored play', identity: { puzzleDate: date, puzzleId: id, puzzleNumber: 224 } };
describe('mobile Discover', () => {
  it('normalizes single-field dates, keeps literal titles and retains old URL semantics', () => {
    expect(parseDiscoverFilter({ search: '12/6' }, date)).toEqual({ order: 'newest', date });
    expect(parseDiscoverFilter({ search: '12/6/2025' }, date)).toEqual({ order: 'newest', date: '2025-12-06' });
    expect(parseDiscoverFilter({ search: date, sort: 'oldest' }, date)).toEqual({ order: 'oldest', date });
    expect(parseDiscoverFilter({ search: '70s/80s/90s' }, date)).toEqual({ order: 'newest', title: '70s/80s/90s' });
    expect(parseDiscoverFilter({ q: '12/6', date }, date)).toEqual({ order: 'newest', title: '12/6', date });
    expect(parseDiscoverFilter({ search: 'Retro', date }, date)).toEqual({ order: 'newest', title: 'Retro', date });
    expect(() => parseDiscoverFilter({ search: '2/30' }, date)).toThrow();
    expect(() => parseDiscoverFilter({ search: ['PRIVATE'] }, date)).toThrow();
    expect(() => parseDiscoverFilter({ search: 'a', q: 'b' }, date)).toThrow();
    const filter = parseDiscoverFilter({ search: '12/6', sort: 'oldest' }, date);
    expect(discoverPath(filter, { puzzleDate: date, editionNumber: 2 }))
      .toBe('/archive?sort=oldest&date=2026-12-06&afterDate=2026-12-06&afterEdition=2');
  });
  it('uses one field, encoded global navigation and no visible submit button', () => {
    expect(discoverSearchUrl(' Mets (70s)* ', 'oldest')).toBe('/archive?search=Mets+%2870s%29*&sort=oldest');
    expect(discoverSearchUrl('', 'newest')).toBe('/archive');
    const html = renderToStaticMarkup(<DiscoverSearchControls initialText="" initialOrder="newest" />);
    expect((html.match(/type="search"/g) ?? []).length).toBe(1);
    expect(html).not.toContain('type="date"');
    expect(html).toContain('type="submit" class="sr-only"');
    expect(html).toContain('Search by title or date');
  });
  it('renders short dates, exact links and compact practice labels', () => {
    const html = renderToStaticMarkup(<OfficialDiscoverRows compact rows={[{ ...row, status: 'Practice · no competitive score' }]} />);
    expect(html).toContain('>12/6</time>'); expect(html).toContain('href="' + row.href + '"');
    expect(html).toContain('>Practice</span>'); expect(html).toContain('Practice · no competitive score');
  });
  it('uses exact local evidence only, with completion preferred over resume', () => {
    const game = { mode: 'Daily', rulesetVersion: 'points-v4', puzzleId: id, puzzleDate: date, puzzleNumber: 224 };
    const history = { status: 'ready', games: [game], unreadableRecords: 0 } as BrowserCompletedGameHistory;
    expect(officialDiscoverStatus(row, history, new Set([id]))).toBe('Results');
    expect(officialDiscoverStatus(row, null, new Set([id]))).toBe('Resume');
    expect(officialDiscoverStatus(row, null, new Set())).toBe('Play');
    expect(officialDiscoverStatus({ ...row, identity: { ...row.identity!, puzzleDate: '2026-12-07' } }, history, new Set())).toBe('Play');
    expect(officialDiscoverStatus({ ...row, identity: { ...row.identity!, puzzleId: 'sibling' } }, history, new Set([id]))).toBe('Play');
    expect(officialDiscoverStatus({ date, href: '/', title: 'Main lineup', status: 'Play / resume' }, history, new Set([id]))).toBe('Play');
    expect(officialDiscoverStatus({ ...row, status: 'Practice · no competitive score' }, history, new Set([id]))).toBe('Practice');
  });
});
