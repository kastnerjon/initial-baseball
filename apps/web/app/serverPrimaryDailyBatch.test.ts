import { beforeEach, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { processPrimaryDailyNotification } from './serverPrimaryDailyBatch';

const mock = vi.hoisted(() => ({ rpc: vi.fn(), getByDate: vi.fn(), getHorizon: vi.fn(), invalidate: vi.fn(), prepare: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('./serverPreparedPrimary', () => ({ prepareOriginalPrimaryFields: mock.prepare }));
vi.mock('./supabaseDailyPuzzleRepository', () => ({
  createSupabaseDailyPuzzleRepository: () => ({ getByDate: mock.getByDate, listByDateRange: async () => [] }),
}));
vi.mock('./dailyAdminWorkflow', () => ({ createDailyAdminWorkflow: () => ({ getHorizon: mock.getHorizon }) }));
vi.mock('./publicDailyPuzzleCache', () => ({ invalidatePublicDailyPuzzleCache: mock.invalidate }));
const db = { rpc: mock.rpc } as unknown as SupabaseClient;
const requested = { puzzleDate: '2099-12-29', canonicalPlayerIds: Array.from({ length: 9 }, (_, i) => 'fixture-' + i), schedule: true };
const roster = requested.canonicalPlayerIds.map((id, i) => ({
  slot: i + 1, player: { canonicalPlayerId: id, revealReady: true, player: { displayName: 'Fixture ' + i } },
}));
const validation = { warnings: [], slots: roster.map(s => ({ slot: s.slot, warnings: [] as string[] })) };
beforeEach(() => {
  vi.resetAllMocks();
  mock.prepare.mockResolvedValue({});
  mock.getByDate.mockResolvedValue(null);
  mock.getHorizon.mockResolvedValue([{ selections: roster, validation }]);
  mock.rpc.mockResolvedValue({ error: null, data: true });
});
async function review() {
  await processPrimaryDailyNotification(db, { lease: 'review', requested, reviewed: null }, false);
  return mock.rpc.mock.calls[0]![1].p_preview;
}
it('reviews exact roster without a primary write even when scheduling is disabled', async () => {
  const preview = await review();
  expect(preview.selections.map((s: {canonicalPlayerId: string}) => s.canonicalPlayerId)).toEqual(requested.canonicalPlayerIds);
  expect(mock.rpc).toHaveBeenCalledTimes(1);
  expect(mock.rpc.mock.calls[0]![0]).toBe('finish_daily_batch_item');
});
it('commits only through the atomic RPC after approval and separate scheduling gate', async () => {
  const reviewed = await review();
  await expect(processPrimaryDailyNotification(db,{lease:'schedule',requested,reviewed},false)).rejects.toThrow();
  await processPrimaryDailyNotification(db,{lease:'schedule',requested,reviewed},true);
  expect(mock.rpc).toHaveBeenLastCalledWith('finish_primary_daily_schedule', expect.objectContaining({
    p_lease:'schedule',p_record:expect.objectContaining({status:'scheduled',revision:1,puzzle_date:requested.puzzleDate}),
  }));
  expect(mock.invalidate).toHaveBeenCalledTimes(1);
});
it('refuses existing date, changed identities and newly discovered warnings', async () => {
  const reviewed = await review();
  mock.getByDate.mockResolvedValueOnce({status:'draft'});
  await expect(processPrimaryDailyNotification(db,{lease:'schedule',requested,reviewed},true)).rejects.toThrow();
  const changed = {...reviewed,selections:[...reviewed.selections].reverse()};
  await expect(processPrimaryDailyNotification(db,{lease:'schedule',requested,reviewed:changed},true)).rejects.toThrow();
  mock.getHorizon.mockResolvedValue([{selections:roster,validation:{...validation,slots:validation.slots.map((s,i)=>i===0?{...s,warnings:['recently-used']}:s)}}]);
  await expect(processPrimaryDailyNotification(db,{lease:'schedule',requested,reviewed},true)).rejects.toThrow();
  expect(mock.rpc).toHaveBeenCalledTimes(1);
});

it('binds the prepared payload digest to the approved batch and commits it atomically', async () => {
  const fields = { prepared_snapshot: { schemaVersion: 1, editorialRevision: 1, clueSnapshot: { pitches: ['frozen'] } } };
  mock.prepare.mockResolvedValue(fields);
  const reviewed = await review();
  expect(reviewed.preparedDigest).toMatch(/^[a-f0-9]{64}$/);
  mock.prepare.mockResolvedValueOnce({ prepared_snapshot: { ...fields.prepared_snapshot, clueSnapshot: { pitches: ['changed'] } } });
  await expect(processPrimaryDailyNotification(db,{lease:'schedule',requested,reviewed},true)).rejects.toThrow();
  expect(mock.rpc).toHaveBeenCalledTimes(1);
  await processPrimaryDailyNotification(db,{lease:'schedule',requested,reviewed},true);
  expect(mock.rpc).toHaveBeenLastCalledWith('finish_primary_daily_schedule',expect.objectContaining({
    p_record:expect.objectContaining(fields),
  }));
});

it('reviews and commits a prepared replacement at the exact scheduled revision', async () => {
  const request = { ...requested, expectedRevision: 3 };
  const target = {
    id: 'daily-' + requested.puzzleDate + '-v1', puzzleDate: requested.puzzleDate,
    puzzleNumber: 100, status: 'scheduled', revision: 3, version: 1,
  };
  mock.getByDate.mockResolvedValue(target);
  const prepared = { prepared_snapshot: { editorialRevision: 4 } };
  mock.prepare.mockResolvedValue(prepared);
  await processPrimaryDailyNotification(db, { lease: 'review', requested: request, reviewed: null }, false);
  expect(mock.rpc).toHaveBeenCalledTimes(1);
  const reviewed = mock.rpc.mock.calls[0]![1].p_preview;
  expect(reviewed).toMatchObject({ expectedRevision: 3, recordId: target.id });
  mock.getByDate.mockResolvedValueOnce({ ...target, revision: 4 });
  await expect(processPrimaryDailyNotification(db, {
    lease: 'schedule', requested: request, reviewed,
  }, true)).rejects.toThrow('Scheduled primary revision changed');
  await expect(processPrimaryDailyNotification(db, {
    lease: 'schedule', requested: request, reviewed: { ...reviewed, expectedRevision: 2 },
  }, true)).rejects.toThrow('Primary approval changed');
  expect(mock.rpc).toHaveBeenCalledTimes(1);
  await processPrimaryDailyNotification(db, { lease: 'schedule', requested: request, reviewed }, true);
  expect(mock.rpc).toHaveBeenLastCalledWith('finish_primary_daily_revision', expect.objectContaining({
    p_record: expect.objectContaining({ id: target.id, revision: 4, status: 'scheduled', ...prepared }),
  }));
});

it('permits only the missing Dec 27 initial schedule during that Pacific date', async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2026-12-27T15:00:00Z'));
    const req = { ...requested, puzzleDate: '2026-12-27' };
    const run = (requested: unknown) => processPrimaryDailyNotification(db, { lease:'review', requested, reviewed:null },false);
    await expect(run(req)).rejects.toThrow('Prepared primary');
    mock.prepare.mockResolvedValue({prepared_snapshot:{schemaVersion:1}});
    await run(req);
    expect(mock.rpc.mock.calls[0]![0]).toBe('finish_daily_batch_item');
    await expect(run({...req,expectedRevision:1})).rejects.toThrow('Future schedule');
    mock.getByDate.mockResolvedValue({status:'scheduled'});
    await expect(run(req)).rejects.toThrow('already exists');
    vi.setSystemTime(new Date('2026-12-28T08:00:00Z'));
    await expect(run(req)).rejects.toThrow('Future schedule');
    await expect(run({...req,puzzleDate:'2026-12-28'})).rejects.toThrow('Future schedule');
    expect(mock.rpc).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
});
