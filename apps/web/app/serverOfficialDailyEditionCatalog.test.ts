import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  readReleasedOfficialDailyTitle, readReleasedOfficialDailyEdition,
  listPrivateOfficialDailyEditionsByDate,
  listPrivateOfficialDailyArchivePage,
  OfficialDailyCatalogError,
} from './serverOfficialDailyEditionCatalog';

const DATE = '2026-11-06';
const NOW = new Date('2026-11-07T12:00:00.000Z');
const IDS = [
  '907f33db-c38f-43c3-8e6b-a3aaf19bbd08',
  '6077ee21-9370-4cf3-aa21-74c50b485591',
  '269b64cf-1242-4775-a2e3-04b999ae088e',
];
const edition = (number: number) => ({
  puzzle_id: 'daily-ed-v1-' + IDS[number - 2],
  puzzle_date: DATE,
  puzzle_number: 194,
  edition_key: 'puzzle-' + number,
  edition_number: number,
  title: 'Puzzle ' + number,
  schema_version: 1,
  ruleset_version: 'points-v4',
});

type Stored = ReturnType<typeof edition> & Record<string, unknown>;

/** Simulate a metadata-only Supabase query and inspect its filters/projection. */
function database(rows: unknown[], error: unknown = null) {
  const query = {
    select: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(), filter: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    limit: vi.fn(async (_max: number) => ({ data: rows, error })),
  };
  const from = vi.fn(() => query);
  return { client: { from } as unknown as SupabaseClient, from, query };
}


/** Exercise real server-side filtering/pagination against stored QA-style reserved rows. */
function databaseWithStoredRows(rows: ReturnType<typeof edition>[]) {
  const db = database([]);
  db.query.limit.mockImplementation(async max => {
    const min = db.query.gte.mock.calls.find(call => call[0] === 'edition_number')?.[1];
    const after = db.query.gt.mock.calls.find(call => call[0] === 'edition_number')?.[1];
    const filtered = rows.filter(row =>
      (min === undefined || row.edition_number >= min)
      && (after === undefined || row.edition_number > after));
    return { data: filtered.slice(0, max), error: null };
  });
  return db;
}

describe('private official Daily date catalog', () => {
  it('returns metadata only, ordered by immutable edition number', async () => {
    const db = database([edition(2), edition(3)]);
    const result = await listPrivateOfficialDailyEditionsByDate(db.client, { puzzleDate: DATE }, NOW);
    expect(result).toEqual({
      puzzleDate: DATE,
      editions: [
        { puzzleId: edition(2).puzzle_id, puzzleDate: DATE, puzzleNumber: 194,
          editionNumber: 2, editionKey: 'puzzle-2', title: 'Puzzle 2' },
        { puzzleId: edition(3).puzzle_id, puzzleDate: DATE, puzzleNumber: 194,
          editionNumber: 3, editionKey: 'puzzle-3', title: 'Puzzle 3' },
      ],
      nextCursor: null,
    });
    expect(db.from).toHaveBeenCalledWith('official_daily_publications');
    expect(db.query.select).toHaveBeenCalledWith(expect.not.stringContaining('clue_snapshot'));
    const selected = db.query.select.mock.calls[0]?.[0] as string;
    expect(selected).not.toContain('canonicalPlayerId');
    expect(selected).not.toContain('hint');
    expect(selected).not.toContain('selections');
    expect(db.query.eq).toHaveBeenCalledWith('puzzle_date', DATE);
    expect(db.query.order).toHaveBeenCalledWith('edition_number', { ascending: true });
    expect(db.query.limit).toHaveBeenCalledWith(51);
    expect(db.query.gt).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('private-player');
  });


  it('excludes historical reserved edition-one rows before date and Archive lookahead', async () => {
    // QA has immutable edition-one publications with real signed attempt history.
    // Never mutate those rows or weaken the strict parser: exclude them in SQL.
    const stored = [
      { ...edition(2), edition_number: 1, edition_key: 'reserved-qa-one' },
      edition(2), edition(3),
    ];
    const dateDb = databaseWithStoredRows(stored);
    const date = await listPrivateOfficialDailyEditionsByDate(dateDb.client,
      { puzzleDate: DATE, pageSize: 1 }, NOW);
    expect(dateDb.query.gte).toHaveBeenCalledWith('edition_number', 2);
    expect(date.editions.map(x => x.editionNumber)).toEqual([2]);
    expect(date.nextCursor).toBe(2);

    const dateNextDb = databaseWithStoredRows(stored);
    const dateNext = await listPrivateOfficialDailyEditionsByDate(dateNextDb.client,
      { puzzleDate: DATE, afterEditionNumber: 2, pageSize: 1 }, NOW);
    expect(dateNextDb.query.gte).toHaveBeenCalledWith('edition_number', 2);
    expect(dateNextDb.query.gt).toHaveBeenCalledWith('edition_number', 2);
    expect(dateNext.editions.map(x => x.editionNumber)).toEqual([3]);

    const archiveDb = databaseWithStoredRows(stored);
    const archive = await listPrivateOfficialDailyArchivePage(archiveDb.client,
      { pageSize: 1 }, NOW);
    expect(archiveDb.query.gte).toHaveBeenCalledWith('edition_number', 2);
    expect(archive.dates[0]?.editions.map(x => x.editionNumber)).toEqual([2]);
    expect(archive.nextCursor).toEqual({ puzzleDate: DATE, editionNumber: 2 });
    expect(JSON.stringify(archive)).not.toContain('reserved-qa-one');
    expect(archiveDb.query.select).toHaveBeenCalledWith(expect.not.stringContaining('clue_snapshot'));
  });

  it('paginates without silently limiting how many editions a day may contain', async () => {
    const first = database([edition(2), edition(3), edition(4)]);
    const page = await listPrivateOfficialDailyEditionsByDate(first.client,
      { puzzleDate: DATE, pageSize: 2 }, NOW);
    expect(page.editions.map(x => x.editionNumber)).toEqual([2, 3]);
    expect(page.nextCursor).toBe(3);
    expect(first.query.limit).toHaveBeenCalledWith(3);

    const second = database([edition(4)]);
    const rest = await listPrivateOfficialDailyEditionsByDate(second.client,
      { puzzleDate: DATE, pageSize: 2, afterEditionNumber: page.nextCursor! }, NOW);
    expect(second.query.gt).toHaveBeenCalledWith('edition_number', 3);
    expect(rest.editions.map(x => x.editionNumber)).toEqual([4]);
    expect(rest.nextCursor).toBeNull();
  });

  it('preserves parser-valid stored titles with repeated spaces across date and Archive page boundaries', async () => {
    const first = database([
      { ...edition(2), title: 'Modern  Era' },
      { ...edition(3), title: 'Mixed  Era' },
    ]);
    const datePage = await listPrivateOfficialDailyEditionsByDate(first.client,
      { puzzleDate: DATE, pageSize: 1 }, NOW);
    expect(datePage.editions.map(x => x.title)).toEqual(['Modern  Era']);
    expect(datePage.nextCursor).toBe(2);

    const archiveFirst = database([
      { ...edition(2), title: 'Modern  Era' },
      { ...edition(3), title: 'Mixed  Era' },
    ]);
    const archivePage = await listPrivateOfficialDailyArchivePage(archiveFirst.client,
      { pageSize: 1 }, NOW);
    expect(archivePage.dates[0]?.editions[0]?.title).toBe('Modern  Era');
    expect(archivePage.nextCursor).toEqual({ puzzleDate: DATE, editionNumber: 2 });

    const archiveNext = database([{ ...edition(3), title: 'Mixed  Era' }]);
    const next = await listPrivateOfficialDailyArchivePage(archiveNext.client,
      { after: archivePage.nextCursor!, pageSize: 1 }, NOW);
    expect(next.dates[0]?.editions[0]?.title).toBe('Mixed  Era');
    expect(next.nextCursor).toBeNull();
  });

  it('hides future editions before Pacific midnight without a database request', async () => {
    const before = database([edition(2)]);
    const early = new Date('2026-11-06T07:59:59.000Z');
    expect(await listPrivateOfficialDailyEditionsByDate(before.client,
      { puzzleDate: DATE }, early))
      .toEqual({ puzzleDate: DATE, editions: [], nextCursor: null });
    expect(before.from).not.toHaveBeenCalled();
    const after = database([edition(2)]);
    const midnight = new Date('2026-11-06T08:00:00.000Z');
    expect((await listPrivateOfficialDailyEditionsByDate(after.client,
      { puzzleDate: DATE }, midnight)).editions).toHaveLength(1);
  });

  it.each([
    { puzzleDate: '2026-02-30' },
    { puzzleDate: 'not-a-date' },
    { puzzleDate: DATE, pageSize: 0 },
    { puzzleDate: DATE, pageSize: 101 },
    { puzzleDate: DATE, pageSize: 1.5 },
    { puzzleDate: DATE, afterEditionNumber: -1 },
    { puzzleDate: DATE, afterEditionNumber: Number.MAX_SAFE_INTEGER + 1 },
  ])('rejects invalid query values before accessing storage', async input => {
    const db = database([edition(2)]);
    await expect(listPrivateOfficialDailyEditionsByDate(db.client, input, NOW))
      .rejects.toThrowError(expect.objectContaining({ kind: 'invalid' }));
    expect(db.from).not.toHaveBeenCalled();
  });

  it.each([
    [ 'wrong issued ID', { puzzle_id: 'daily-ed-v1-not-a-uuid' } ],
    [ 'wrong date', { puzzle_date: '2026-11-07' } ],
    [ 'wrong daily number', { puzzle_number: 193 } ],
    [ 'wrong ruleset', { ruleset_version: 'points-v5' } ],
    [ 'wrong title', { title: '<private-hint>' } ],
    [ 'wrong key', { edition_key: 'Unsafe/Puzzle' } ],
    [ 'invalid edition', { edition_number: 0 } ],
    [ 'reserved primary edition', { edition_number: 1 } ],
  ] as const)('fails closed on malformed %s metadata', async (_label, change) => {
    const db = database([{ ...edition(2), ...change }]);
    await expect(listPrivateOfficialDailyEditionsByDate(db.client, { puzzleDate: DATE }, NOW))
      .rejects.toThrowError(expect.objectContaining({ kind: 'unavailable' }));
  });

  it('rejects a reserved primary edition in either current-day or historical metadata', async () => {
    const primaryNumber = { ...edition(2), edition_number: 1 };
    const today = database([primaryNumber]);
    await expect(listPrivateOfficialDailyEditionsByDate(today.client, { puzzleDate: DATE }, NOW))
      .rejects.toMatchObject({ kind: 'unavailable' });
    const historical = database([primaryNumber]);
    await expect(listPrivateOfficialDailyArchivePage(historical.client, {}, NOW))
      .rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('rejects duplicate/out-of-order pages instead of creating unstable cursors', async () => {
    const db = database([edition(3), edition(2)]);
    await expect(listPrivateOfficialDailyEditionsByDate(db.client, { puzzleDate: DATE }, NOW))
      .rejects.toBeInstanceOf(OfficialDailyCatalogError);
    const dup = database([edition(2), edition(2)]);
    await expect(listPrivateOfficialDailyEditionsByDate(dup.client, { puzzleDate: DATE }, NOW))
      .rejects.toBeInstanceOf(OfficialDailyCatalogError);
  });

  it('redacts private provider errors and does not return partial results', async () => {
    const db = database([edition(2) as Stored], { message: 'private-player secret-hint' });
    try {
      await listPrivateOfficialDailyEditionsByDate(db.client, { puzzleDate: DATE }, NOW);
      throw new Error('Expected a failure');
    } catch (error) {
      expect(error).toBeInstanceOf(OfficialDailyCatalogError);
      expect(String(error)).not.toContain('private-player');
      expect(String(error)).not.toContain('secret-hint');
    }
  });
});

describe('private cross-date Archive catalog', () => {
  const older = { ...edition(4), puzzle_date: '2026-11-05', puzzle_number: 193 };
  it('continues a partially returned day before moving to older dates', async () => {
    const db = database([edition(2), edition(3)]);
    const first = await listPrivateOfficialDailyArchivePage(db.client, { pageSize: 1 }, NOW);
    expect(first.nextCursor).toEqual({ puzzleDate: DATE, editionNumber: 2 });
    expect(first.dates.map(group => group.editions.map(item => item.puzzleId))).toEqual([[edition(2).puzzle_id]]);
    expect(db.query.select).toHaveBeenCalledWith(expect.not.stringContaining('clue_snapshot'));
    expect(db.query.lt).toHaveBeenCalledWith('puzzle_date', '2026-11-07');
    expect(db.query.order.mock.calls).toEqual([['puzzle_date', { ascending: false }], ['edition_number', { ascending: true }]]);
    const next = database([edition(3), older]);
    const page = await listPrivateOfficialDailyArchivePage(next.client, { after: first.nextCursor!, pageSize: 2 }, NOW);
    expect(next.query.or).toHaveBeenCalledWith('puzzle_date.lt.2026-11-06,and(puzzle_date.eq.2026-11-06,edition_number.gt.2)');
    expect(page.dates.map(group => group.puzzleDate)).toEqual([DATE, older.puzzle_date]);
    expect(page.nextCursor).toBeNull();
  });

  it('never includes a current-day edition in the Archive, even with a bad provider response', async () => {
    const current = new Date('2026-11-06T12:00:00.000Z');
    const badProvider = database([edition(2)]);
    await expect(listPrivateOfficialDailyArchivePage(badProvider.client, {}, current))
      .rejects.toMatchObject({ kind: 'unavailable' });
    expect(badProvider.query.lt).toHaveBeenCalledWith('puzzle_date', DATE);

    const cursorProvider = database([]);
    await expect(listPrivateOfficialDailyArchivePage(cursorProvider.client, {
      after: { puzzleDate: DATE, editionNumber: 2 },
    }, current)).rejects.toMatchObject({ kind: 'invalid' });
    expect(cursorProvider.from).not.toHaveBeenCalled();

    const completed = database([edition(2)]);
    const pastPage = await listPrivateOfficialDailyArchivePage(completed.client, {}, NOW);
    expect(pastPage.dates[0]?.editions[0]?.puzzleId).toBe(edition(2).puzzle_id);
    expect(completed.query.lt).toHaveBeenCalledWith('puzzle_date', '2026-11-07');
  });

  it('rejects invalid cursors before query construction and future or stale rows before projection', async () => {
    const db = database([]);
    for (const after of [{ puzzleDate: '2026-11-06,or', editionNumber: 2 }, { puzzleDate: DATE, editionNumber: 0 }]) {
      await expect(listPrivateOfficialDailyArchivePage(db.client, { after }, NOW)).rejects.toMatchObject({ kind: 'invalid' });
    }
    expect(db.from).not.toHaveBeenCalled();
    for (const rows of [[edition(2)], [older, edition(3)], [{ ...edition(3), puzzle_date: '2026-11-08' }]]) {
      await expect(listPrivateOfficialDailyArchivePage(database(rows).client,
        { after: { puzzleDate: DATE, editionNumber: 2 } }, NOW)).rejects.toMatchObject({ kind: 'unavailable' });
    }
  });
});

describe('released edition heading', () => {
  const row = edition(2);
  it('opens at Pacific midnight by exact ID and date without selecting answers', async () => {
    const db = database([row]);
    const read = (instant: string) =>
      readReleasedOfficialDailyTitle(db.client, row.puzzle_id, DATE, new Date(instant));
    expect(await read('2026-11-06T07:59:59Z')).toBeNull();
    expect(db.from).not.toHaveBeenCalled();
    expect(await read('2026-11-06T08:00:00Z')).toBe(row.title);
    expect(db.query.eq.mock.calls).toEqual([['puzzle_id', row.puzzle_id], ['puzzle_date', DATE]]);
    expect(db.query.limit).toHaveBeenCalledWith(1);
    expect(db.query.select).toHaveBeenCalledWith(
      'puzzle_id,puzzle_date,puzzle_number,edition_key,edition_number,title,schema_version,ruleset_version',
    );
  });

  it('preserves direct links to issued edition one even though discovery reserves that slot', async () => {
    const historic = { ...row, edition_number: 1, edition_key: 'reserved-qa-one', title: 'Original' };
    const db = database([historic]);
    expect(await readReleasedOfficialDailyTitle(db.client, row.puzzle_id, DATE, NOW)).toBe('Original');
    expect(db.query.gte).not.toHaveBeenCalled();
    const invalid = database([{ ...historic, edition_number: 0 }]);
    await expect(readReleasedOfficialDailyTitle(invalid.client, row.puzzle_id, DATE, NOW))
      .rejects.toThrow(OfficialDailyCatalogError);
  });

  it('never substitutes a sibling or discloses provider errors', async () => {
    const read = (db: ReturnType<typeof database>) =>
      readReleasedOfficialDailyTitle(db.client, row.puzzle_id, DATE, NOW);
    expect(await read(database([]))).toBeNull();
    expect(await read(database([edition(3)]))).toBeNull();
    await expect(read(database([{ ...row, puzzle_date: '2026-11-05' }]))).rejects.toThrow(OfficialDailyCatalogError);
    await expect(read(database([], { message: 'private' }))).rejects.toThrow(OfficialDailyCatalogError);
  });
});

it('filters the entire released Discover catalog before oldest-first keyset lookahead', async () => {
  const date = '2026-12-06';
  const db = database([{ ...edition(3), puzzle_date: date, puzzle_number: 224, title: 'Mets (70s)' }]);
  const now = new Date('2026-12-06T12:00:00Z');
  const page = await listPrivateOfficialDailyArchivePage(db.client,
    { after: { puzzleDate: date, editionNumber: 2 }, pageSize: 1 }, now,
    { order: 'oldest', includeToday: true, title: 'Mets (70s)', date });
  expect(page.dates[0]?.editions.map(x => x.editionNumber)).toEqual([3]);
  expect(db.query.lte).toHaveBeenCalledWith('puzzle_date', date);
  expect(db.query.gte).toHaveBeenCalledWith('puzzle_date', date);
  expect(db.query.filter).toHaveBeenCalledWith('title', 'imatch', 'Mets \\(70s\\)');
  expect(db.query.order).toHaveBeenCalledWith('puzzle_date', { ascending: true });
  expect(db.query.or).toHaveBeenCalledWith('puzzle_date.gt.2026-12-06,and(puzzle_date.eq.2026-12-06,edition_number.gt.2)');
  expect(db.query.limit).toHaveBeenCalledWith(2);
});

it('reads competition mode from scalar metadata and rejects missing or unknown mode after cutover', async () => {
  vi.stubEnv('OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED', 'true');
  try {
    const ranked = { ...edition(2), competition_mode: 'ranked' };
    const practice = { ...edition(3), competition_mode: 'legacy-practice' };
    const db = database([ranked, practice]);
    const choice = await listPrivateOfficialDailyEditionsByDate(db.client, { puzzleDate: DATE }, NOW);
    expect(choice.editions.map(entry => entry.competitionMode)).toEqual(['ranked', 'legacy-practice']);
    expect(db.query.select.mock.calls[0]?.[0]).toContain('competition_mode');
    expect(db.query.select.mock.calls[0]?.[0]).not.toContain('clue_snapshot');
    const exact = database([ranked]);
    expect(await readReleasedOfficialDailyEdition(exact.client, ranked.puzzle_id, undefined, NOW))
      .toMatchObject({ competitionMode: 'ranked', puzzleId: ranked.puzzle_id });
    expect(exact.query.lte).toHaveBeenCalledWith('puzzle_date', '2026-11-07');
    for (const competition_mode of [undefined, null, 'invalid']) {
      const invalid = database([{ ...ranked, competition_mode }]);
      await expect(readReleasedOfficialDailyEdition(invalid.client, ranked.puzzle_id, DATE, NOW))
        .rejects.toMatchObject({ kind: 'unavailable' });
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

it('propagates a caller deadline through exact-edition metadata reads', async () => {
  const row = edition(2);
  const db = database([row]);
  const controller = new AbortController();
  await readReleasedOfficialDailyEdition(db.client, row.puzzle_id, DATE, NOW, controller.signal);
  expect(db.query.abortSignal).toHaveBeenCalledWith(controller.signal);
});
