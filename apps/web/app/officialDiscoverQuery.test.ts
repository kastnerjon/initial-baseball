import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
vi.mock('server-only', () => ({}));
import { compareDiscoverSlots, discoverMainMatches, discoverPath, discoverTitlePattern, parseDiscoverFilter } from './officialDiscoverQuery';
import { getDailyPuzzleNumber } from '@initial-baseball/daily';
import { listPrivateOfficialDailyArchivePage } from './serverOfficialDailyEditionCatalog';
import { listPrivateLegacyPrimaryDailyPublications } from './serverLegacyPrimaryDailyArchiveCatalog';
import { mergePrivateOfficialDailyArchive, type UnifiedArchiveSources } from './unifiedOfficialDailyArchiveMerge';
import { readPrivateOfficialDiscover } from './serverUnifiedOfficialDailyArchiveSection';

const today = '2026-12-07';
const old = '2026-12-06';
const NOW = new Date('2026-12-07T12:00:00Z');
const ID = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
const named = (date: string, n: number, title = 'Retro') => ({
  puzzle_id: n === 2 ? ID : 'daily-ed-v1-6077ee21-9370-4cf3-aa21-74c50b485591',
  puzzle_date: date, puzzle_number: getDailyPuzzleNumber(date), edition_key: 'puzzle-' + n,
  edition_number: n, title, schema_version: 1, ruleset_version: 'points-v4',
});
function database(rows: unknown[]) {
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), lt: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(), gt: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(), filter: vi.fn<(_column: string, _operator: string, _pattern: string) => unknown>().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn(async (_limit: number) => ({ data: rows, error: null })),
  };
  return { query, client: { from: vi.fn(() => query) } as unknown as SupabaseClient };
}

describe('global official Discover', () => {
  it('preserves literal punctuation and filters on continuation', () => {
    const filter = parseDiscoverFilter({ q: ' Mets (70s)* ', sort: 'oldest', date: old });
    expect(filter).toEqual({ title: 'Mets (70s)*', order: 'oldest', date: old });
    expect(discoverTitlePattern(filter.title!)).toBe('Mets \\(70s\\)\\*');
    expect(discoverPath(filter, { puzzleDate: old, editionNumber: 2 }))
      .toBe('/archive?sort=oldest&q=Mets+%2870s%29*&date=2026-12-06&afterDate=2026-12-06&afterEdition=2');
    expect(discoverMainMatches({ order: 'newest', title: 'MAIN' }, old)).toBe(true);
    expect(discoverMainMatches({ order: 'newest' }, '2026-12-05')).toBe(false);
  });
  it.each([{ q: ['Mets'] }, { q: 'a'.repeat(81) }, { q: 'a\nb' }, { sort: 'random' }, { date: '2026-02-30' }])
    ('rejects invalid input', query => expect(() => parseDiscoverFilter(query)).toThrow());
  it('pushes literal title/date filters before bounded storage lookahead and uses oldest-first cursor', async () => {
    const db = database([named(today, 3, 'Mets (70s)')]);
    const page = await listPrivateOfficialDailyArchivePage(db.client,
      { after: { puzzleDate: today, editionNumber: 2 }, pageSize: 1 }, NOW,
      { order: 'oldest', includeToday: true, title: 'Mets (70s)', date: today });
    expect(page.dates[0]?.editions.map(x => x.editionNumber)).toEqual([3]);
    expect(db.query.lte).toHaveBeenCalledWith('puzzle_date', today);
    expect(db.query.gte).toHaveBeenCalledWith('puzzle_date', old);
    expect(db.query.eq).toHaveBeenCalledWith('puzzle_date', today);
    expect(db.query.filter).toHaveBeenCalledWith('title', 'imatch', 'Mets \\(70s\\)');
    expect(db.query.order).toHaveBeenCalledWith('puzzle_date', { ascending: true });
    expect(db.query.or).toHaveBeenCalledWith('puzzle_date.gt.2026-12-07,and(puzzle_date.eq.2026-12-07,edition_number.gt.2)');
    expect(db.query.limit).toHaveBeenCalledWith(2);
    expect(db.query.select).toHaveBeenCalledWith(expect.not.stringContaining('clue_snapshot'));
  });
  it('finds a matching older named edition outside the unfiltered first page', async () => {
    const rows = Array.from({ length: 35 }, (_, i) => ({ ...named(today, 3), edition_number: i + 2 }))
      .concat([named(old, 2, 'Mets')]);
    const db = database([]);
    db.query.limit.mockImplementation(async limit => {
      const pattern = db.query.filter.mock.calls[0]?.[2];
      const filtered = typeof pattern === 'string' ? rows.filter(r => new RegExp(pattern, 'i').test(r.title)) : rows;
      return { data: filtered.slice(0, limit), error: null };
    });
    const result = await listPrivateOfficialDailyArchivePage(db.client, { pageSize: 30 }, NOW,
      { order: 'newest', includeToday: true, title: 'Mets' });
    expect(result.dates[0]?.editions[0]?.puzzleId).toBe(ID);
    expect(result.nextCursor).toBeNull();
  });
  it('rejects future or pre-library named rows and excludes today when chooser is off', async () => {
    for (const [date, includeToday] of [['2026-12-08', true], ['2026-12-05', true], [today, false]] as const) {
      await expect(listPrivateOfficialDailyArchivePage(database([named(date, 2)]).client, {}, NOW,
        { order: 'newest', includeToday })).rejects.toMatchObject({ kind: 'unavailable' });
    }
  });
  it('only reads marked original-primary metadata within the forward library', async () => {
    const db = database([{
      id: 'daily-'+old+'-v1', puzzle_date: old, puzzle_number: getDailyPuzzleNumber(old),
      status: 'scheduled', version: 1, lineup_contract_version: 1, published_at: null,
      revision: 2, sealed_snapshot_date: old, receipt: { puzzle_date: old,
        puzzle_id: 'daily-'+old+'-editorial-12345678', puzzle_number: getDailyPuzzleNumber(old),
        ruleset_version: 'points-v4', editorial_revision: 1, issued_at: '2026-12-05T12:00:00Z' },
    }]);
    const page = await listPrivateLegacyPrimaryDailyPublications(db.client, {}, NOW, true,
      { order: 'oldest', date: old });
    expect(page.publications[0]?.sealedPrimaryPuzzleId).toBe('daily-'+old+'-editorial-12345678');
    expect(db.query.gte).toHaveBeenCalledWith('puzzle_date', old);
    expect(db.query.not).toHaveBeenCalledWith('sealed_snapshot_date', 'is', null);
    expect(db.query.eq).toHaveBeenCalledWith('puzzle_date', old);
  });
  it('merges current main, siblings and past originals across either cursor direction without duplicates', async () => {
    const original = { editorialRecordId: 'daily-'+old+'-v1', puzzleDate: old,
      puzzleNumber: getDailyPuzzleNumber(old), publishedAt: null, sealedPrimaryPuzzleId: 'daily-'+old+'-editorial-12345678' };
    const extras = [2, 3].map(n => ({ puzzleId: named(today, n).puzzle_id, puzzleDate: today,
      puzzleNumber: getDailyPuzzleNumber(today), editionNumber: n, title: 'Retro' }));
    for (const order of ['newest', 'oldest'] as const) {
      const sources: UnifiedArchiveSources = {
        primary: async q => ({ publications: q.afterDate === undefined
          || (order === 'oldest' ? old > q.afterDate : old < q.afterDate) ? [original] : [], nextCursor: null }),
        secondary: async q => ({ dates: [{ puzzleDate: today, editions: extras.filter(e =>
          !q.after || compareDiscoverSlots(e, q.after, order) > 0) }], nextCursor: null }),
      };
      const visited: string[] = [];
      let after: { puzzleDate: string; editionNumber: number } | undefined;
      for (let i = 0; i < 5; i++) {
        const page = await mergePrivateOfficialDailyArchive(sources, {
          pageSize: 1, discover: { order, currentPrimary: true }, ...(after ? { after } : {}),
        }, NOW);
        visited.push(...page.dates.flatMap(g => g.editions.map(e => e.puzzleDate+':'+e.editionNumber)));
        if (!page.nextCursor) break;
        after = page.nextCursor;
      }
      expect(visited).toEqual(order === 'newest'
        ? [today+':1', today+':2', today+':3', old+':1'] : [old+':1', today+':1', today+':2', today+':3']);
    }
  });
  it('returns no future/pre-library matches without creating the privileged client', async () => {
    const createClient = vi.fn();
    const environment = { OFFICIAL_DAILY_EDITION_ARCHIVE_ENABLED:'true',
      OFFICIAL_DAILY_EDITION_PRACTICE_UI_ENABLED:'true', OFFICIAL_DAILY_EDITION_HTTP_ENABLED:'true',
      OFFICIAL_DAILY_EDITION_PRIVATE_RUNTIME_ENABLED:'true' };
    for (const date of ['2026-12-05', '2026-12-08']) {
      expect(await readPrivateOfficialDiscover({ date }, { now: NOW, environment, createClient }))
        .toEqual({ dates: [], nextCursor: null });
    }
    expect(createClient).not.toHaveBeenCalled();
  });
});
