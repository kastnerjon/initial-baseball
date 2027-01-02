import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getDailyPuzzleNumber } from '@initial-baseball/daily';

const mocked = vi.hoisted(() => ({ primary: vi.fn(), secondary: vi.fn(), client: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('./serverSupabaseClient', () => ({ createServerSupabaseClient: mocked.client }));
vi.mock('./serverLegacyPrimaryDailyArchiveCatalog', () => ({
  listPrivateLegacyPrimaryDailyPublications: mocked.primary,
}));
vi.mock('./serverOfficialDailyEditionCatalog', async importOriginal => ({
  ...(await importOriginal<typeof import('./serverOfficialDailyEditionCatalog')>()),
  listPrivateOfficialDailyArchivePage: mocked.secondary,
}));

import { readPrivateUnifiedOfficialDailyArchive, readPrivateOfficialDiscover } from './serverUnifiedOfficialDailyArchiveSection';

const NOW = new Date('2026-11-07T12:00:00.000Z');
const ON = {
  OFFICIAL_DAILY_EDITION_ARCHIVE_ENABLED: 'true',
  OFFICIAL_DAILY_EDITION_PRACTICE_UI_ENABLED: 'true',
  OFFICIAL_DAILY_EDITION_HTTP_ENABLED: 'true',
  OFFICIAL_DAILY_EDITION_PRIVATE_RUNTIME_ENABLED: 'true',
};
const ID = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';

beforeEach(() => {
  vi.resetAllMocks();
  mocked.client.mockReturnValue({} as SupabaseClient);
  mocked.primary.mockResolvedValue({
    publications: [{ editorialRecordId: 'daily-2026-11-05-v1',
      puzzleDate: '2026-11-05', puzzleNumber: 193,
      publishedAt: '2026-11-06T08:00:02.356Z' }], nextCursor: null,
  });
  mocked.secondary.mockResolvedValue({
    dates: [{ puzzleDate: '2026-11-05', editions: [{
      puzzleId: ID, puzzleDate: '2026-11-05', puzzleNumber: 193,
      editionNumber: 2, title: 'Modern',
    }] }], nextCursor: null,
  });
});

describe('private unified official Daily Archive source composition', () => {
  it('touches neither privileged client nor catalog with any gate OFF', async () => {
    expect(await readPrivateUnifiedOfficialDailyArchive({}, { environment: {} })).toBeNull();
    for (const flag of Object.keys(ON)) {
      const env = { ...ON, [flag]: 'TRUE' };
      expect(await readPrivateUnifiedOfficialDailyArchive(
        { afterDate: 'invalid', afterEdition: '0' }, { environment: env },
      )).toBeNull();
    }
    expect(mocked.client).not.toHaveBeenCalled();
    expect(mocked.primary).not.toHaveBeenCalled();
    expect(mocked.secondary).not.toHaveBeenCalled();
  });

  it('shares exactly one service client and one Pacific clock for both catalog sources', async () => {
    const page = await readPrivateUnifiedOfficialDailyArchive({}, { environment: ON, now: NOW });
    expect(page?.dates[0]?.editions.map(e => e.editionNumber)).toEqual([1, 2]);
    expect(page?.dates[0]?.editions[0]).toMatchObject({
      kind: 'legacy-primary', puzzleId: null, title: 'Puzzle 1',
    });
    expect(page?.dates[0]?.editions[1]).toMatchObject({
      kind: 'official-secondary', puzzleId: ID, title: 'Modern',
    });
    expect(mocked.client).toHaveBeenCalledTimes(1);
    const client = mocked.client.mock.results[0]!.value;
    expect(mocked.primary).toHaveBeenCalledWith(client, { pageSize: 31 }, NOW);
    expect(mocked.secondary).toHaveBeenCalledWith(client, { pageSize: 31 }, NOW);
    expect(JSON.stringify(page)).not.toContain('editorialRecordId');
    expect(JSON.stringify(page)).not.toContain('selections');
    expect(JSON.stringify(page)).not.toContain('clue_snapshot');
  });

  it('only selects sealed metadata with the extra exact-true replay and authoritative reader flags', async () => {
    const env = { ...ON, ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED: 'true',
      ORIGINAL_PRIMARY_ARCHIVE_REPLAY_ENABLED: 'true' };
    const id = 'daily-2026-11-05-editorial-12345678';
    mocked.primary.mockResolvedValue({ publications: [{
      editorialRecordId: 'daily-2026-11-05-v1', puzzleDate: '2026-11-05', puzzleNumber: 193,
      publishedAt: null, sealedPrimaryPuzzleId: id,
    }], nextCursor: null });
    const page = await readPrivateUnifiedOfficialDailyArchive({}, { environment: env, now: NOW });
    expect(mocked.primary).toHaveBeenCalledWith(expect.anything(), { pageSize: 31 }, NOW, true);
    expect(page?.dates[0]?.editions[0]).toMatchObject({ kind: 'sealed-primary', puzzleId: id });
    for (const flag of ['ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED', 'ORIGINAL_PRIMARY_ARCHIVE_REPLAY_ENABLED']) {
      await readPrivateUnifiedOfficialDailyArchive({}, { environment: { ...env, [flag]: 'TRUE' }, now: NOW });
      expect(mocked.primary).toHaveBeenLastCalledWith(expect.anything(), { pageSize: 31 }, NOW);
    }
  });

  it('binds date/edition cursor to both sources, continuing within the same date', async () => {
    mocked.primary.mockResolvedValue({ publications: [], nextCursor: null });
    const page = await readPrivateUnifiedOfficialDailyArchive({
      afterDate: '2026-11-05', afterEdition: '1',
    }, { environment: ON, now: NOW });
    expect(page?.dates[0]?.editions.map(e => e.editionNumber)).toEqual([2]);
    expect(mocked.primary).toHaveBeenCalledWith(expect.anything(), {
      afterDate: '2026-11-05', pageSize: 31,
    }, NOW);
    expect(mocked.secondary).toHaveBeenCalledWith(expect.anything(), {
      after: { puzzleDate: '2026-11-05', editionNumber: 1 }, pageSize: 31,
    }, NOW);
  });

  it('rejects malformed/current/future cursors before privileged client access', async () => {
    for (const bad of [
      { afterDate: '2026-11-05' },
      { afterDate: '2026-11-05', afterEdition: '0' },
      { afterDate: '2026-11-05', afterEdition: '02' },
      { afterDate: ['2026-11-05'], afterEdition: '2' },
      { afterDate: '2026-11-07', afterEdition: '1' },
      { afterDate: '2026-11-08', afterEdition: '1' },
    ]) {
      await expect(readPrivateUnifiedOfficialDailyArchive(
        bad, { environment: ON, now: NOW },
      )).rejects.toMatchObject({ kind: 'invalid' });
    }
    expect(mocked.client).not.toHaveBeenCalled();
  });

  it('redacts either provider fault without returning a partial Archive', async () => {
    mocked.secondary.mockRejectedValueOnce(new Error('SECONDARY_SERVICE_ROLE_SECRET'));
    await expect(readPrivateUnifiedOfficialDailyArchive(
      {}, { environment: ON, now: NOW },
    )).rejects.toMatchObject({ kind: 'unavailable' });
    mocked.primary.mockRejectedValueOnce(new Error('PRIMARY_PRIVATE_PLAYER_ID'));
    await expect(readPrivateUnifiedOfficialDailyArchive(
      {}, { environment: ON, now: NOW },
    )).rejects.toMatchObject({ kind: 'unavailable' });
    expect(mocked.client).toHaveBeenCalledTimes(2);
  });
});

it('passes global filters to storage and excludes nonmatching virtual mains before paging', async () => {
  const now = new Date('2026-12-07T12:00:00Z');
  const env = { ...ON, OFFICIAL_DAILY_EDITION_CHOICE_ENABLED: 'true',
    ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED: 'true', ORIGINAL_PRIMARY_ARCHIVE_REPLAY_ENABLED: 'true' };
  mocked.secondary.mockResolvedValue({ dates: [{ puzzleDate: '2026-12-06', editions: [{
    puzzleId: ID, puzzleDate: '2026-12-06', puzzleNumber: 224, editionNumber: 2, title: 'Mets' }] }], nextCursor: null });
  const page = await readPrivateOfficialDiscover({ q: 'Mets', sort: 'oldest', date: '2026-12-06' }, { environment: env, now });
  expect(page?.dates[0]?.editions.map(e => e.kind)).toEqual(['official-secondary']);
  expect(mocked.primary).not.toHaveBeenCalled();
  expect(mocked.secondary).toHaveBeenCalledWith(expect.anything(), { pageSize: 31 }, now,
    { title: 'Mets', order: 'oldest', date: '2026-12-06', includeToday: true }, undefined);
  mocked.secondary.mockClear();
  expect(await readPrivateOfficialDiscover({ date: '2026-12-08' }, { environment: env, now }))
    .toEqual({ dates: [], nextCursor: null });
  expect(mocked.secondary).not.toHaveBeenCalled();
});

describe('status catalog before display pagination', () => {
  const options = { environment: ON, view:'status' as const, now:new Date('2026-12-28T19:00:00Z') };
  const editions = Array.from({length:501}, (_,i)=>({
    puzzleId: ID.slice(0,-4)+String(i).padStart(4,'0'), title:'Lineup '+i,
    puzzleDate:'2026-12-06', puzzleNumber:224, editionNumber:i+2,
  }));
  function directory(count:number) {
    mocked.secondary.mockImplementation((_db, {after,pageSize}) => {
      const offset = after ? after.editionNumber-1 : 0;
      return { dates:[{puzzleDate:'2026-12-06',editions:editions.slice(0,count).slice(offset,offset+pageSize)}], nextCursor:null };
    });
  }
  it.each(['oldest','newest'])('retains every slot including split days, %s', async sort=>{
    directory(110);
    const page=await readPrivateOfficialDiscover({sort,q:'Lineup'},options);
    expect(page?.dates.flatMap(d=>d.editions.map(e=>e.puzzleId))).toEqual(editions.slice(0,110).map(e=>e.puzzleId));
    expect(page?.nextCursor).toBeNull();
    expect(mocked.secondary).toHaveBeenCalledTimes(2);
    expect(mocked.client).toHaveBeenCalledTimes(1);
  });
  it('refuses a partial catalog, an external starting cursor or an excessive traversal', async ()=>{
    directory(501);
    await expect(readPrivateOfficialDiscover({afterDate:'2026-12-06',afterEdition:'30'},options)).rejects.toMatchObject({kind:'invalid'});
    expect(mocked.client).not.toHaveBeenCalled();
    await expect(readPrivateOfficialDiscover({q:'Lineup'},options)).rejects.toMatchObject({kind:'unavailable'});
    expect(mocked.secondary).toHaveBeenCalledTimes(5);
  });
});

describe('published games by Pacific date', () => {
  const environment = { ...ON, VERCEL_ENV: 'preview', OFFICIAL_DAILY_EDITION_CHOICE_ENABLED: 'true',
    OFFICIAL_DAILY_COMPETITIVE_UI_QA: 'true', OFFICIAL_DAILY_EDITION_COMPETITIVE_HTTP_ENABLED: 'true',
    OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED: 'true', ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED: 'true',
    ORIGINAL_PRIMARY_ARCHIVE_REPLAY_ENABLED: 'true' };
  const options = { environment, now: new Date('2027-01-09T07:59:59Z'), view: 'recent' as const };
  const primary = (puzzleDate: string) => ({ puzzleDate, puzzleNumber: getDailyPuzzleNumber(puzzleDate),
    sealedPrimaryPuzzleId: 'daily-' + puzzleDate + '-editorial-12345678' });
  const named = (puzzleDate: string, i: number) => ({
    puzzleDate, puzzleNumber: getDailyPuzzleNumber(puzzleDate), puzzleId: ID.slice(0, -4) + String(i).padStart(4, '0'),
    editionNumber: i + 2, competitionMode: 'ranked', title: 'Game ' + i,
  });
  it('keeps five released dates, including a named-only day and every eligible same-day occurrence', async () => {
    const dates = ['2027-01-08', '2027-01-07', '2027-01-06', '2027-01-05', '2027-01-04', '2027-01-03'];
    mocked.primary.mockResolvedValue({ publications: dates.slice(2).map(primary), nextCursor: null });
    mocked.secondary.mockResolvedValue({ dates: dates.map((puzzleDate, i) => ({
      puzzleDate, editions: [named(puzzleDate, i), { ...named(puzzleDate, i + 10), competitionMode: 'legacy-practice' },
        { ...named(puzzleDate, i + 20), competitionMode: undefined }],
    })), nextCursor: null });
    const result = await readPrivateOfficialDiscover({}, options);
    expect(result?.dates.map(day => day.puzzleDate)).toEqual(dates.slice(0, 5));
    expect(result?.dates.map(day => day.editions.map(entry => entry.kind))).toEqual([
      ['current-primary', 'official-secondary'], ['official-secondary'],
      ...Array(3).fill(['sealed-primary', 'official-secondary']),
    ]);
    expect(mocked.secondary.mock.calls[0]?.[3]).toEqual({ order: 'newest', includeToday: true });
    expect(result?.nextCursor).toBeNull();
  });
  it('joins a dense day across pages and rejects incomplete or repeated identities instead of giving a partial count', async () => {
    const puzzleDate = '2027-01-08';
    const editions = Array.from({ length: 500 }, (_, i) => named(puzzleDate, i));
    mocked.primary.mockResolvedValue({ publications: [], nextCursor: null });
    let count = 120;
    mocked.secondary.mockImplementation((_db, { after, pageSize }) => {
      const start = after ? after.editionNumber - 1 : 0;
      return { dates: [{ puzzleDate, editions: editions.slice(start, Math.min(start + pageSize, count)) }], nextCursor: null };
    });
    const result = await readPrivateOfficialDiscover({}, options);
    expect(result?.dates).toHaveLength(1);
    expect(result?.dates[0]?.editions.map(e => e.editionNumber)).toEqual(Array.from({ length: 121 }, (_, i) => i + 1));
    expect(mocked.secondary).toHaveBeenCalledTimes(2);
    count = 500;
    mocked.secondary.mockClear();
    await expect(readPrivateOfficialDiscover({}, options)).rejects.toMatchObject({ kind: 'unavailable' });
    expect(mocked.secondary).toHaveBeenCalledTimes(5);
    count = 120;
    mocked.secondary.mockClear();
    editions[119]!.puzzleId = editions[0]!.puzzleId;
    await expect(readPrivateOfficialDiscover({}, options)).rejects.toMatchObject({ kind: 'unavailable' });
    expect(mocked.secondary).toHaveBeenCalledTimes(2);
  });
  it('includes every December game when crossing into January without pulling any January editions', async () => {
    const puzzleDate = '2026-12-31';
    mocked.primary.mockResolvedValue({ publications: [primary(puzzleDate)], nextCursor: null });
    mocked.secondary.mockResolvedValue({ dates: [{ puzzleDate, editions: [named(puzzleDate, 0), named(puzzleDate, 1)] }],
      nextCursor: null });
    const result = await readPrivateOfficialDiscover({ month: '2026-12' }, { ...options, view: 'calendar' });
    expect(result?.dates[0]?.editions.map(e => e.editionNumber)).toEqual([1, 2, 3]);
    expect(mocked.secondary.mock.calls[0]?.[1].after).toEqual({ puzzleDate: '2027-01-01', editionNumber: 2_147_483_647 });
    expect(mocked.primary.mock.calls[0]?.[1].afterDate).toBe('2027-01-01');
  });
  it('leaves the legacy strip primary-only and rejects date-window cursors before any catalog read', async () => {
    await expect(readPrivateOfficialDiscover({ afterDate: '2027-01-04', afterEdition: '2' }, options))
      .rejects.toMatchObject({ kind: 'invalid' });
    expect(mocked.client).not.toHaveBeenCalled();
    mocked.primary.mockResolvedValue({ publications: [primary('2027-01-07')], nextCursor: null });
    const strip = await readPrivateOfficialDiscover({}, { ...options, view: 'strip' });
    expect(strip?.dates.map(d => d.puzzleDate)).toEqual(['2027-01-08', '2027-01-07']);
    expect(mocked.secondary).not.toHaveBeenCalled();
    expect(mocked.primary.mock.calls[0]?.[1]).toEqual({ pageSize: 11 });
  });
});
