import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getDailyPuzzleNumber } from '@initial-baseball/daily';
import { previewOriginalPrimarySeal, sealApprovedOriginalPrimary } from './serverOriginalPrimarySealing';

vi.mock('server-only', () => ({}));
vi.mock('./serverCanonicalData', () => {
  const resolveCanonicalPlayerId = (id: string) => 'canonical:' + id;
  return { resolveCanonicalPlayerId, createDailyPlayerIdResolver: () => resolveCanonicalPlayerId };
});
vi.mock('@initial-baseball/baseball-data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@initial-baseball/baseball-data')>();
  const template = actual.dailyEligiblePlayers.find(p => p.careerStats !== null)!;
  const players = Array.from({ length: 9 }, (_, i) => ({
    ...template, id: 'seal-' + i, fullName: 'Seal Player ' + i, displayName: 'Seal Player ' + i,
  }));
  return { ...actual, dailyEligiblePlayers: players, baseballPlayers: players };
});

const date = '2026-12-06';
const before = '2026-12-05T12:00:00Z';
const ids = Array.from({ length: 9 }, (_, i) => 'canonical:seal-' + i);
const future = () => '2026-12-05';

function fixture() {
  const row = {
    id: 'daily-' + date + '-v1', puzzle_date: date, puzzle_number: getDailyPuzzleNumber(date),
    version: 1, revision: 1, status: 'scheduled', lineup_contract_version: 1,
    selections: ids.map((canonicalPlayerId, i) => ({ slot: i + 1, canonicalPlayerId, source: 'manual' })),
    created_at: before, created_by: 'editor', updated_at: before, updated_by: 'editor',
    scheduled_at: before, scheduled_by: 'editor', published_at: null, published_by: null,
    archived_at: null, archived_by: null, sealed_snapshot_date: null as string | null,
  };
  let receipt: Record<string, unknown> | null = null;
  const read = vi.fn(async (table: string) => ({
    data: structuredClone(table === 'daily_editorial_puzzles' ? row : receipt), error: null,
  }));
  const selections: Array<{ table: string; columns: string }> = [];
  const from = vi.fn((table: string) => ({
    select: (columns: string) => {
      selections.push({ table, columns });
      return { eq: () => ({ maybeSingle: async () => {
        const result = await read(table);
        if (table === 'original_primary_snapshots' && result.data && !columns.split(',').includes('issuance_mode')) {
          delete (result.data as Record<string, unknown>).issuance_mode;
        }
        return result;
      } }) };
    },
  }));
  const commit = (args: Record<string, unknown>) => {
    receipt = { puzzle_id: args.p_id, puzzle_date: args.p_date, puzzle_number: args.p_number,
      ruleset_version: 'points-v4', editorial_revision: args.p_revision,
      clue_snapshot: args.p_clues, issued_at: before };
    row.sealed_snapshot_date = date;
    row.revision++;
  };
  const rpc = vi.fn(async (_name: string, args: Record<string, unknown>) => {
    commit(args);
    return { data: 'created', error: null };
  });
  const client = { from, rpc } as unknown as SupabaseClient;
  const preview = () => previewOriginalPrimarySeal(client, date, future);
  return { row, read, rpc, client, preview, commit, selections, receipt: () => receipt,
    setReceipt: (value: Record<string, unknown> | null) => { receipt = value; } };
}

describe('explicit original primary seal', () => {
  it('previews metadata only and seals the reviewed exact canonical payload and actor', async () => {
    const f = fixture();
    const approved = await f.preview();
    expect(Object.keys(approved).sort()).toEqual(['digest', 'expectedRevision', 'puzzleDate', 'puzzleId']);
    expect(approved.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(f.rpc).not.toHaveBeenCalled();
    await expect(sealApprovedOriginalPrimary(f.client, approved, 'editor', future))
      .resolves.toEqual({ status: 'created', puzzleId: approved.puzzleId });
    expect(f.rpc).toHaveBeenCalledTimes(1);
    expect(f.rpc).toHaveBeenCalledWith('seal_original_primary', {
      p_date: date, p_number: f.row.puzzle_number, p_id: approved.puzzleId,
      p_revision: 1, p_clues: expect.objectContaining({ pitches: expect.any(Array) }), p_actor: 'editor',
    });
    await expect(sealApprovedOriginalPrimary(f.client, approved, 'editor', () => date))
      .resolves.toEqual({ status: 'existing', puzzleId: approved.puzzleId });
    expect(f.rpc).toHaveBeenCalledTimes(1);
  });

  it('reads the explicit release mode on a marked same-day receipt retry without issuing again', async () => {
    const f = fixture();
    const approved = await f.preview();
    await sealApprovedOriginalPrimary(f.client, approved, 'editor', future);
    f.setReceipt({ ...f.receipt()!, issuance_mode: 'release', issued_at: date + 'T12:00:00Z' });
    vi.stubEnv('ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED', 'true');
    vi.stubEnv('ORIGINAL_PRIMARY_REQUIRED_FROM', date);
    try {
      await expect(sealApprovedOriginalPrimary(f.client, approved, 'editor', () => date))
        .resolves.toEqual({ status: 'existing', puzzleId: approved.puzzleId });
      expect(f.selections.at(-1)?.columns.split(',')).toContain('issuance_mode');
      expect(f.rpc).toHaveBeenCalledTimes(1);
      f.setReceipt({ ...f.receipt()!, issuance_mode: 'advance' });
      await expect(sealApprovedOriginalPrimary(f.client, approved, 'editor', () => date))
        .rejects.toMatchObject({ kind: 'unavailable' });
      expect(f.rpc).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllEnvs(); }
  });

  it('rejects stale revisions, wrong digest and rollover before any mutation', async () => {
    const f = fixture();
    const approved = await f.preview();
    for (const input of [
      { ...approved, digest: '0'.repeat(64) },
      { ...approved, expectedRevision: 0 },
    ]) {
      await expect(sealApprovedOriginalPrimary(f.client, input, 'editor', future))
        .rejects.toMatchObject({ kind: 'conflict' });
    }
    await expect(sealApprovedOriginalPrimary(f.client, approved, 'editor', () => date))
      .rejects.toMatchObject({ kind: 'conflict' });
    f.row.revision++;
    await expect(sealApprovedOriginalPrimary(f.client, approved, 'editor', future))
      .rejects.toMatchObject({ kind: 'conflict' });
    expect(f.rpc).not.toHaveBeenCalled();
  });

  it('reconciles response loss only from the matching committed marker and receipt', async () => {
    const f = fixture();
    const approved = await f.preview();
    f.rpc.mockImplementationOnce(async (_name, args) => {
      f.commit(args);
      throw new Error('provider secret');
    });
    await expect(sealApprovedOriginalPrimary(f.client, approved, 'editor', future))
      .resolves.toEqual({ status: 'existing', puzzleId: approved.puzzleId });
    expect(f.rpc).toHaveBeenCalledTimes(1);
    await expect(sealApprovedOriginalPrimary(f.client, { ...approved, digest: '0'.repeat(64) }, 'editor', future))
      .rejects.toMatchObject({ kind: 'conflict' });
    f.setReceipt(null);
    await expect(sealApprovedOriginalPrimary(f.client, approved, 'editor', future))
      .rejects.toMatchObject({ kind: 'unavailable' });
    expect(f.rpc).toHaveBeenCalledTimes(1);
  });

  it('never treats a staging receipt without a marker or provider success alone as sealed', async () => {
    const f = fixture();
    const approved = await f.preview();
    f.rpc.mockImplementationOnce(async (_name, args) => {
      f.commit(args);
      f.row.sealed_snapshot_date = null;
      f.row.revision--;
      return { data: 'created', error: null };
    });
    await expect(sealApprovedOriginalPrimary(f.client, approved, 'editor', future))
      .rejects.toMatchObject({ kind: 'unavailable' });
    expect(f.receipt()).not.toBeNull();
    expect(f.rpc).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid dates and non-scheduled candidates without mutation', async () => {
    const f = fixture();
    await expect(previewOriginalPrimarySeal(f.client, '2026-02-30', future))
      .rejects.toMatchObject({ kind: 'invalid' });
    await expect(previewOriginalPrimarySeal(f.client, date, () => date))
      .rejects.toMatchObject({ kind: 'conflict' });
    f.row.status = 'draft';
    Object.assign(f.row, { scheduled_at: null, scheduled_by: null });
    await expect(f.preview()).rejects.toMatchObject({ kind: 'conflict' });
    expect(f.rpc).not.toHaveBeenCalled();
  });
});
