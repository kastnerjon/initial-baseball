import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  LegacyPrimaryArchiveError,
  listPrivateLegacyPrimaryDailyPublications,
} from './serverLegacyPrimaryDailyArchiveCatalog';

const NOW = new Date('2026-11-07T12:00:00.000Z');
function row(date: string, number: number) {
  return {
    id: 'daily-' + date + '-v1', puzzle_date: date, puzzle_number: number,
    status: 'published', version: 1, lineup_contract_version: 1,
    published_at: '2026-11-06T08:00:02.356Z',
  };
}
const nov5 = row('2026-11-05', 193);
const nov4 = row('2026-11-04', 192);
const nov3 = row('2026-11-03', 191);
function database(rows: unknown[], error: unknown = null) {
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), or: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(), lte: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn(async () => ({ data: rows, error })),
  };
  const from = vi.fn(() => query);
  return { client: { from } as unknown as SupabaseClient, from, query };
}

describe('private legacy primary publication metadata, not gameplay identity', () => {
  it('reads only published metadata, not selections, answers, authors or derived gameplay IDs', async () => {
    const db = database([nov5, nov4]);
    const page = await listPrivateLegacyPrimaryDailyPublications(db.client, {}, NOW);
    expect(page).toEqual({
      publications: [
        { editorialRecordId: nov5.id, puzzleDate: nov5.puzzle_date,
          puzzleNumber: 193, publishedAt: nov5.published_at },
        { editorialRecordId: nov4.id, puzzleDate: nov4.puzzle_date,
          puzzleNumber: 192, publishedAt: nov4.published_at },
      ], nextCursor: null,
    });
    expect(db.from).toHaveBeenCalledWith('daily_editorial_puzzles');
    const columns = db.query.select.mock.calls[0]![0] as string;
    for (const secret of ['selections', 'canonicalPlayer', 'clue', 'hint', 'created_by', 'published_by']) {
      expect(columns).not.toContain(secret);
    }
    expect(db.query.eq.mock.calls).toEqual([
      ['status', 'published'], ['version', 1], ['lineup_contract_version', 1],
    ]);
    expect(db.query.lt).toHaveBeenCalledWith('puzzle_date', '2026-11-07');
    expect(db.query.lte).toHaveBeenCalledWith('published_at', NOW.toISOString());
    expect(db.query.limit).toHaveBeenCalledWith(31);
    expect(page.publications[0]).not.toHaveProperty('puzzleId');
  });

  it('links only past marked metadata, including a scheduled primary that has rolled over', async () => {
    const marked = { ...nov5, status: 'scheduled', published_at: null, revision: 2,
      sealed_snapshot_date: nov5.puzzle_date,
      receipt: { puzzle_date: nov5.puzzle_date, puzzle_id: 'daily-2026-11-05-editorial-12345678',
        puzzle_number: 193, ruleset_version: 'points-v4', editorial_revision: 1,
        issued_at: '2026-11-04T12:00:00Z' } };
    const unmarked = { ...nov4, sealed_snapshot_date: null, receipt: null };
    const db = database([marked, unmarked]);
    const page = await listPrivateLegacyPrimaryDailyPublications(db.client, {}, NOW, true);
    expect(page.publications[0]).toMatchObject({ sealedPrimaryPuzzleId: marked.receipt.puzzle_id, publishedAt: null });
    expect(page.publications[1]).not.toHaveProperty('sealedPrimaryPuzzleId');
    const columns = db.query.select.mock.calls[0]![0] as string;
    expect(columns).toContain('daily_editorial_puzzles_sealed_snapshot_date_fkey');
    for (const secret of ['selections', 'clue', 'hint', 'created_by', 'published_by']) expect(columns).not.toContain(secret);
    expect(db.query.or).toHaveBeenCalledTimes(1);
    for (const bad of [{ ...marked, receipt: null }, { ...marked, sealed_snapshot_date: null },
      { ...marked, revision: 1 }, { ...marked, receipt: { ...marked.receipt, issued_at: '2026-11-05T12:00:00Z' } },
      { ...marked, receipt: { ...marked.receipt, puzzle_id: 'daily-ed-v1-wrong' } }]) {
      await expect(listPrivateLegacyPrimaryDailyPublications(database([bad]).client, {}, NOW, true))
        .rejects.toMatchObject({ kind: 'unavailable' });
    }
  });

  it('lists same-day release and legacy advance receipts together without private content', async () => {
    vi.stubEnv('ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED', 'true');
    vi.stubEnv('ORIGINAL_PRIMARY_REQUIRED_FROM', '2026-11-05');
    try {
      const marked = (source: typeof nov5, mode: string, issuedAt: string) => ({ ...source,
        status: 'scheduled', published_at: null, revision: 2, sealed_snapshot_date: source.puzzle_date,
        receipt: { puzzle_date: source.puzzle_date, puzzle_id: 'daily-'+source.puzzle_date+'-editorial-12345678',
          puzzle_number: source.puzzle_number, ruleset_version: 'points-v4', editorial_revision: 1,
          issued_at: issuedAt, issuance_mode: mode } });
      const db = database([marked(nov5, 'release', '2026-11-05T12:00:00Z'), marked(nov4, 'advance', '2026-11-03T12:00:00Z')]);
      const page = await listPrivateLegacyPrimaryDailyPublications(db.client, {}, NOW, true);
      expect(page.publications.map(p=>p.sealedPrimaryPuzzleId)).toEqual(['daily-2026-11-05-editorial-12345678','daily-2026-11-04-editorial-12345678']);
      const projection = db.query.select.mock.calls[0]![0] as string;
      expect(projection).toContain('issuance_mode');
      expect(projection).not.toContain('clue_snapshot');
    } finally { vi.unstubAllEnvs(); }
  });

  it('continues strictly after the last returned date', async () => {
    const first = database([nov5, nov4, nov3]);
    const page = await listPrivateLegacyPrimaryDailyPublications(first.client, { pageSize: 2 }, NOW);
    expect(page.publications.map(p => p.puzzleDate)).toEqual(['2026-11-05', '2026-11-04']);
    expect(page.nextCursor).toBe('2026-11-04');
    const later = database([nov3]);
    const rest = await listPrivateLegacyPrimaryDailyPublications(
      later.client, { afterDate: page.nextCursor!, pageSize: 2 }, NOW,
    );
    expect(later.query.lt).toHaveBeenCalledWith('puzzle_date', '2026-11-04');
    expect(rest.publications.map(p => p.puzzleDate)).toEqual(['2026-11-03']);
    expect(rest.nextCursor).toBeNull();
  });

  it('rejects malformed cursors and page sizes before touching the provider', async () => {
    const bad = [
      { afterDate: '2026-02-30' }, { afterDate: '2026-11-07' },
      { afterDate: '2026-11-08' }, { afterDate: '2026-11-05,or' },
      { pageSize: 0 }, { pageSize: 101 }, { pageSize: 1.5 },
      { afterDate: ['2026-11-05'] }, { unexpected: true },
    ];
    for (const input of bad) {
      const db = database([nov5]);
      await expect(listPrivateLegacyPrimaryDailyPublications(
        db.client, input as never, NOW,
      )).rejects.toMatchObject({ kind: 'invalid' });
      expect(db.from).not.toHaveBeenCalled();
    }
  });

  it('keeps historical eligibility strict at Pacific midnight', async () => {
    const db = database([row('2026-11-06', 194)]);
    await expect(listPrivateLegacyPrimaryDailyPublications(
      db.client, {}, new Date('2026-11-07T07:59:59.000Z'),
    )).rejects.toMatchObject({ kind: 'unavailable' });
    expect(db.query.lt).toHaveBeenCalledWith('puzzle_date', '2026-11-06');
    const after = await listPrivateLegacyPrimaryDailyPublications(
      db.client, {}, new Date('2026-11-07T08:00:00.000Z'),
    );
    expect(after.publications).toHaveLength(1);
    expect(db.query.lt).toHaveBeenCalledWith('puzzle_date', '2026-11-07');
  });

  it.each([
    ['current day', row('2026-11-07', 195)],
    ['future publication timestamp', { ...nov5, published_at: '2026-11-08T00:00:00Z' }],
    ['draft', { ...nov5, status: 'draft' }],
    ['scheduled', { ...nov5, status: 'scheduled' }],
    ['missing proof', { ...nov5, published_at: null }],
    ['bad number', { ...nov5, puzzle_number: 8 }],
    ['wrong version', { ...nov5, version: 2 }],
    ['wrong contract', { ...nov5, lineup_contract_version: 2 }],
    ['spoofed editorial ID', { ...nov5, id: 'daily-2026-11-05-editorial-hash' }],
    ['invalid date', { ...nov5, puzzle_date: '2026-02-30' }],
  ])('rejects %s with no partial results', async (_reason, value) => {
    await expect(listPrivateLegacyPrimaryDailyPublications(
      database([value]).client, {}, NOW,
    )).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('fails closed on duplicates, reordering and cursor violations', async () => {
    for (const rows of [[nov4, nov5], [nov5, nov5]]) {
      await expect(listPrivateLegacyPrimaryDailyPublications(database(rows).client, {}, NOW))
        .rejects.toBeInstanceOf(LegacyPrimaryArchiveError);
    }
    await expect(listPrivateLegacyPrimaryDailyPublications(
      database([nov5]).client, { afterDate: '2026-11-05' }, NOW,
    )).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('redacts provider errors', async () => {
    const db = database([nov5], { message: 'HIDDEN_PLAYERS_OR_PROVIDER_SECRET' });
    try {
      await listPrivateLegacyPrimaryDailyPublications(db.client, {}, NOW);
      throw new Error('Expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(LegacyPrimaryArchiveError);
      expect(String(error)).not.toContain('HIDDEN_PLAYERS_OR_PROVIDER_SECRET');
    }
  });
});

it('Discover filters old or unmarked primaries before pagination and verifies returned receipts', async () => {
  const date = '2026-12-06';
  const marked = { ...row(date, 224), status: 'scheduled', published_at: null, revision: 2,
    sealed_snapshot_date: date, receipt: { puzzle_date: date,
      puzzle_id: 'daily-2026-12-06-editorial-12345678', puzzle_number: 224,
      ruleset_version: 'points-v4', editorial_revision: 1, issued_at: '2026-12-05T12:00:00Z' } };
  const db = database([marked]);
  const now = new Date('2026-12-07T12:00:00Z');
  const filter = { order: 'oldest' as const, date };
  const page = await listPrivateLegacyPrimaryDailyPublications(db.client, {}, now, true, filter);
  expect(page.publications[0]?.sealedPrimaryPuzzleId).toBe(marked.receipt.puzzle_id);
  expect(db.query.gte).toHaveBeenCalledWith('puzzle_date', date);
  expect(db.query.not).toHaveBeenCalledWith('sealed_snapshot_date', 'is', null);
  expect(db.query.eq).toHaveBeenCalledWith('puzzle_date', date);
  expect(db.query.order).toHaveBeenCalledWith('puzzle_date', { ascending: true });
  await expect(listPrivateLegacyPrimaryDailyPublications(
    database([{ ...row(date, 224), published_at: '2026-12-06T12:00:00Z', sealed_snapshot_date: null, receipt: null }]).client,
    {}, now, true, filter)).rejects.toMatchObject({ kind: 'unavailable' });
});

it('projects only scalar prepared metadata for past dates and preserves exact original identity', async () => {
  vi.stubEnv('ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED','true');
  vi.stubEnv('ORIGINAL_PRIMARY_REQUIRED_FROM','2026-12-10');
  vi.stubEnv('ORIGINAL_PRIMARY_RELEASE_MODE','prepared');
  try {
    const date = '2026-12-10';
    const { getDailyPuzzleNumber } = await import('@initial-baseball/daily');
    const number = getDailyPuzzleNumber(date);
    const id = 'daily-'+date+'-editorial-12345678';
    const value = { ...row(date,number), status:'scheduled',published_at:null,revision:2,
      sealed_snapshot_date:null,receipt:null,prepared_id:id,prepared_date:date,prepared_number:String(number),
      prepared_revision:'2',prepared_schema:'1',prepared_ruleset:'points-v4',prepared_at:'2026-12-09T12:00:00Z' };
    const db=database([value]);
    const now=new Date('2026-12-11T12:00:00Z');
    const page=await listPrivateLegacyPrimaryDailyPublications(db.client,{},now,true,{order:'newest'});
    expect(page.publications[0]?.sealedPrimaryPuzzleId).toBe(id);
    const columns=db.query.select.mock.calls[0]![0] as string;
    expect(columns).toContain('prepared_id:prepared_snapshot->>puzzleId');
    expect(columns).not.toMatch(/(?:^|,)prepared_snapshot(?:,|$)|clueSnapshot|selections/);
    expect(db.query.or.mock.calls[0]![0]).toContain('prepared_snapshot.not.is.null');
    expect(db.query.not).not.toHaveBeenCalled();
    const recovered = {...value,...row('2026-12-27',245),status:'scheduled',published_at:null,
      revision:1,prepared_revision:'1',prepared_date:'2026-12-27',prepared_number:'245',
      prepared_id:'daily-2026-12-27-editorial-12345678',prepared_at:'2026-12-27T14:00:00Z'};
    const list = (item: typeof recovered) => listPrivateLegacyPrimaryDailyPublications(
      database([item]).client,{},new Date('2026-12-28T08:00:01Z'),true,{order:'newest'});
    expect((await list(recovered)).publications[0]?.sealedPrimaryPuzzleId).toBe(recovered.prepared_id);
    await expect(list({...recovered,revision:2,prepared_revision:'2'})).rejects.toThrow();
    await expect(list({...recovered,prepared_at:'2026-12-28T08:00:00Z'})).rejects.toThrow();
    for(const invalid of [{...value,prepared_revision:'1'},{...value,prepared_at:'2026-12-10T12:00:00Z'}])
      await expect(listPrivateLegacyPrimaryDailyPublications(database([invalid]).client,{},now,true,{order:'newest'})).rejects.toThrow();
  } finally { vi.unstubAllEnvs(); }
});
