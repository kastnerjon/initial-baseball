import { describe, expect, it, vi } from 'vitest';
import { baseballPlayers, dailyEligiblePlayers } from '@initial-baseball/baseball-data';
import { createEditorialDailyPuzzleId, getDailyPuzzleNumber, type ProductionCanonicalDailySelector } from '@initial-baseball/daily';
import type { SupabaseClient } from '@supabase/supabase-js';
import { captureOriginalPrimary } from './serverOriginalPrimarySnapshot';
import { prepareOriginalPrimaryFields } from './serverPreparedPrimary';
import { decodeDailyPuzzleRow } from './supabaseDailyPuzzleRowCodec';
import { createAuthoritativeOriginalPrimarySource, readMarkedOriginalPrimary, readCurrentFrozenPrimaryIdentity } from './serverAuthoritativeOriginalPrimary';
import { isAuthoritativeOriginalPrimaryReadEnabled } from './originalPrimaryReadAvailability';
import { loadCurrentDailyBootstrap } from './currentDailyBootstrap';
import type { DailyBootstrap } from './dailyRuntimeContracts';

vi.mock('server-only', () => ({}));
vi.mock('./serverCanonicalData', () => {
  const resolveCanonicalPlayerId = (id: string) => 'canonical:' + id;
  return { resolveCanonicalPlayerId, createDailyPlayerIdResolver: () => resolveCanonicalPlayerId };
});
vi.mock('@initial-baseball/baseball-data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@initial-baseball/baseball-data')>();
  const template = actual.dailyEligiblePlayers.find(player => player.careerStats !== null)!;
  const players = Array.from({ length: 9 }, (_, i) => ({
    ...template, id: 'reader-' + i, fullName: 'Reader Player ' + i, displayName: 'Reader Player ' + i,
  }));
  return { ...actual, dailyEligiblePlayers: players, baseballPlayers: players };
});
const date = '2026-12-05';
const before = '2026-12-04T12:00:00Z';
const observed = '2026-12-05T12:00:00Z';
const ids = Array.from({ length: 9 }, (_, i) => 'canonical:reader-' + i);
const row = () => ({
  id: 'daily-' + date + '-v1', puzzle_date: date, puzzle_number: getDailyPuzzleNumber(date),
  version: 1, revision: 1, status: 'scheduled', lineup_contract_version: 1,
  selections: ids.map((canonicalPlayerId, i) => ({ slot: i + 1, canonicalPlayerId, source: 'manual' })),
  created_at: before, created_by: 'editor', updated_at: before, updated_by: 'editor',
  scheduled_at: before, scheduled_by: 'editor', published_at: null, published_by: null,
  archived_at: null, archived_by: null, sealed_snapshot_date: null as string | null,
});
const response = () => ({ editorial: row(), receipt: null as unknown, observed_at: observed });
function fixture(data: unknown, start: string | null = null, prepared: string | null = null) {
  const withCutoff = (data && typeof data === 'object') ? { ...data, required_from: start, prepared_from: prepared } : data;
  const rpc = vi.fn().mockResolvedValue({ data: withCutoff, error: null });
  const select = vi.fn(() => dailyEligiblePlayers.map(player => ({
    player, canonicalPlayerId: 'canonical:' + player.id,
  }))) as unknown as ProductionCanonicalDailySelector;
  const source = createAuthoritativeOriginalPrimarySource(
    { rpc } as unknown as Pick<SupabaseClient, 'rpc'>, select, () => date, start, prepared,
  );
  return { rpc, select, source };
}
async function sealedResponse() {
  const data = response();
  const live = await fixture(data).source(date);
  const receipt = captureOriginalPrimary(live, 'points-v4');
  const clues = structuredClone(receipt.clueSnapshot);
  Object.assign(clues.pitches[0]!, { hintValues: ['frozen-not-regenerated', ...clues.pitches[0]!.hintValues.slice(1)] });
  data.editorial.sealed_snapshot_date = date;
  data.editorial.revision = 2;
  data.receipt = {
    puzzle_id: receipt.puzzleId, puzzle_date: date, puzzle_number: receipt.puzzleNumber,
    ruleset_version: receipt.rulesetVersion, editorial_revision: 1, clue_snapshot: clues, issued_at: before,
  };
  return { data, live, clues };
}

describe('authoritative original primary source', () => {
  it('requires a verified receipt from the inclusive cutoff, even without an editorial row', async () => {
    for (const editorial of [row(), null]) {
      const { source, select } = fixture({ ...response(), editorial }, date);
      await expect(source(date)).rejects.toThrow();
      expect(select).not.toHaveBeenCalled();
    }
    expect((await fixture(response(), '2026-12-06').source(date)).originalPrimarySealed).toBeUndefined();
    const { data } = await sealedResponse();
    expect((await fixture(data, date).source(date)).originalPrimarySealed).toBe(true);
  });
  it('reconciles a lost automatic release response using the same-day marked receipt', async () => {
    const { data, live } = await sealedResponse();
    const { rpc, source, select } = fixture(response(), date);
    rpc.mockResolvedValueOnce({ data: { ...response(), required_from: date }, error: null });
    rpc.mockRejectedValueOnce(new Error('response lost'));
    rpc.mockResolvedValueOnce({ data: { ...data, required_from: date,
      receipt: { ...(data.receipt as object), issued_at: observed, issuance_mode: 'release' } }, error: null });
    const released = await source(date);
    expect(released.originalPrimarySealed).toBe(true);
    expect(released.id).toBe(live.id);
    expect(Object.values(released.pitches[0]!.hints)).toContain('frozen-not-regenerated');
    expect(rpc).toHaveBeenNthCalledWith(2, 'release_original_primary', expect.objectContaining({
      p_date: date, p_number: live.puzzleNumber, p_id: live.id, p_revision: 1, p_required_from: date,
    }));
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(select).not.toHaveBeenCalled();
  });
  it('fails closed on cutoff mismatch, historical unmarked dates and missing readback', async () => {
    const { rpc, source, select } = fixture(response(), date);
    rpc.mockResolvedValueOnce({ data: { ...response(), required_from: null }, error: null });
    await expect(source(date)).rejects.toThrow();
    expect(rpc).toHaveBeenCalledTimes(1);
    const historic = createAuthoritativeOriginalPrimarySource({ rpc } as unknown as Pick<SupabaseClient, 'rpc'>,
      select, () => '2026-12-06', date);
    rpc.mockResolvedValueOnce({ data: { ...response(), required_from: date, observed_at: '2026-12-06T12:00:00Z' }, error: null });
    await expect(historic(date)).rejects.toThrow();
    expect(rpc).toHaveBeenCalledTimes(2);
    await expect(source(date)).rejects.toThrow();
    expect(rpc).toHaveBeenCalledTimes(5);
    expect(select).not.toHaveBeenCalled();
  });
  it('reuses unsealed editorial selection and deterministic fallback without admitting a stage', async () => {
    const { source, rpc, select } = fixture(response());
    const live = await source(date);
    expect(live.id).toBe(createEditorialDailyPuzzleId(date, ids));
    expect(live.originalPrimarySealed).toBeUndefined();
    expect(live.pitches.map(p => p.player.playerId)).toEqual(ids);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('read_authoritative_original_primary', { p_date: date });
    expect(select).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: { editorial: null, receipt: null, observed_at: observed }, error: null });
    await source(date);
    expect(select).toHaveBeenCalledWith(date);
    expect(baseballPlayers).toHaveLength(9);
  });

  it('restores the marked snapshot with frozen clues, original identity and existing status', async () => {
    const { data, live, clues } = await sealedResponse();
    const { source, rpc, select } = fixture(data);
    const restored = await source(date);
    expect(restored.id).toBe(live.id);
    expect(restored.status).toBe('scheduled');
    expect(restored.originalPrimarySealed).toBe(true);
    const layout = clues.hintLayout[0]!;
    expect(restored.pitches[0]!.hints[layout.hintType]).toBe('frozen-not-regenerated');
    expect(restored.pitches[0]!.hints[layout.hintType]).not.toBe(live.pitches[0]!.hints[layout.hintType]);
    await source(date);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(select).not.toHaveBeenCalled();
  });

  it('rejects bad provider data and never falls back for a configured failure', async () => {
    const { data } = await sealedResponse();
    const invalid = [
      { ...data, receipt: null },
      { ...data, editorial: { ...data.editorial, sealed_snapshot_date: null } },
      { ...data, editorial: { ...data.editorial, sealed_snapshot_date: undefined } },
      { ...data, editorial: { ...data.editorial, revision: 1 } },
      { ...data, editorial: { ...data.editorial, id: 'wrong' } },
      { ...data, editorial: { ...data.editorial, selections: [...data.editorial.selections].reverse().map((s, i) => ({...s,slot:i+1})) } },
      { ...data, receipt: { ...(data.receipt as object), puzzle_id: 'wrong' } },
      { ...data, receipt: { ...(data.receipt as object), issued_at: observed } },
      { ...data, observed_at: before },
      { ...data, observed_at: 'invalid' },
      { ...data, editorial: null },
    ];
    const { source, rpc, select } = fixture(data);
    for (const value of invalid) {
      rpc.mockResolvedValueOnce({ data: value, error: null });
      await expect(source(date)).rejects.toThrow(/^Unable to read authoritative Daily puzzle\.$/);
    }
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'private answer' } });
    await expect(source(date)).rejects.toThrow(/^Unable to read authoritative Daily puzzle\.$/);
    await expect(source('2026-12-06')).rejects.toThrow(/^Unable to read authoritative Daily puzzle\.$/);
    expect(select).not.toHaveBeenCalled();
  });

  it('admits only the exact released marked original without deterministic fallback', async () => {
    const { data, live } = await sealedResponse();
    const { rpc } = fixture(data);
    const client = { rpc } as unknown as Pick<SupabaseClient, 'rpc'>;
    const tomorrow = () => '2026-12-06';
    const later = { ...data, observed_at: '2026-12-06T12:00:00Z' };
    rpc.mockResolvedValue({ data: later, error: null });
    const replay = await readMarkedOriginalPrimary(client, date, live.id, tomorrow);
    expect(replay?.id).toBe(live.id);
    expect(replay?.pitches[0]!.hints).not.toEqual(live.pitches[0]!.hints);
    rpc.mockResolvedValueOnce({ data, error: null });
    expect((await readMarkedOriginalPrimary(client, date, live.id, () => date))?.id).toBe(live.id);
    expect(await readMarkedOriginalPrimary(client, date, live.id, () => '2026-12-04')).toBeNull();
    expect(await readMarkedOriginalPrimary(client, date, 'archive-beta-v1-daily-223', tomorrow)).toBeNull();
    expect(await readMarkedOriginalPrimary(client, date, 'daily-' + date + '-editorial-ffffffff', tomorrow)).toBeNull();
    rpc.mockResolvedValueOnce({ data: { ...later, observed_at: before }, error: null });
    await expect(readMarkedOriginalPrimary(client, date, live.id, tomorrow)).rejects.toThrow('Unable to read authoritative Daily puzzle.');
    rpc.mockResolvedValueOnce({ data: { ...response(), observed_at: later.observed_at }, error: null });
    expect(await readMarkedOriginalPrimary(client, date, live.id, tomorrow)).toBeNull();
    rpc.mockResolvedValueOnce({ data: { ...later, receipt: null }, error: null });
    await expect(readMarkedOriginalPrimary(client, date, live.id, tomorrow)).rejects.toThrow('Unable to read authoritative Daily puzzle.');
    rpc.mockResolvedValueOnce({ data: { ...later, editorial: { ...data.editorial, sealed_snapshot_date: null } }, error: null });
    await expect(readMarkedOriginalPrimary(client, date, live.id, tomorrow)).rejects.toThrow('Unable to read authoritative Daily puzzle.');
  });

  it('requires explicit exact-true flag', () => {
    for (const value of [undefined, '', 'TRUE', ' true ', '1']) {
      expect(isAuthoritativeOriginalPrimaryReadEnabled({ ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED: value })).toBe(false);
    }
    expect(isAuthoritativeOriginalPrimaryReadEnabled({ ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED: 'true' })).toBe(true);
  });

  it('retries today bootstrap across midnight, but never returns a mismatched puzzle', async () => {
    const next = '2026-12-06';
    let current = date;
    const getBootstrap = vi.fn(async (d: string) => {
      current = next;
      return { puzzle: { puzzleDate: d } } as DailyBootstrap;
    });
    expect((await loadCurrentDailyBootstrap({ getBootstrap }, 'points-v4', () => current)).puzzle.puzzleDate).toBe(next);
    expect(getBootstrap.mock.calls).toEqual([[date, 'points-v4'], [next, 'points-v4']]);
    await expect(loadCurrentDailyBootstrap({ getBootstrap: async () => ({ puzzle: { puzzleDate: date } } as DailyBootstrap) }, 'points-v4', () => next)).rejects.toThrow('Daily date mismatch');
  });
});

describe('prepared primary authority', () => {
  it('keeps the current puzzle and marked replay readable while staging a future cutoff', async () => {
    const cutoff = '2026-12-06';
    const { rpc, select, source } = fixture(response(), cutoff, cutoff);
    const inactive = { ...response(), required_from: null, prepared_from: null };
    const legacy = await fixture(response()).source(date);
    rpc.mockResolvedValueOnce({ data: inactive, error: null });
    expect(await source(date)).toEqual(legacy);
    rpc.mockResolvedValueOnce({ data: { ...response(), required_from: cutoff, prepared_from: cutoff }, error: null });
    expect(await source(date)).toEqual(legacy);
    const { data, live } = await sealedResponse();
    rpc.mockResolvedValueOnce({ data: { ...data, required_from: null, prepared_from: null }, error: null });
    const client = { rpc } as unknown as Pick<SupabaseClient, 'rpc'>;
    const replay = await readMarkedOriginalPrimary(client, date, live.id, () => date, cutoff, cutoff);
    expect(replay?.id).toBe(live.id);
    expect(Object.values(replay!.pitches[0]!.hints)).toContain('frozen-not-regenerated');
    rpc.mockResolvedValueOnce({ data: inactive, error: null });
    expect(await readMarkedOriginalPrimary(client, date, live.id, () => date, cutoff, cutoff)).toBeNull();
    expect(rpc.mock.calls.map(([method]) => method)).toEqual(Array(4).fill('read_authoritative_original_primary'));
    expect(select).not.toHaveBeenCalled();
  });

  it('rejects missing schema, conflicting policies and inactive policy after either clock reaches the cutoff', async () => {
    const cutoff = '2026-12-06';
    const inactive = { ...response(), required_from: null, prepared_from: null };
    const { rpc, select, source } = fixture(response(), cutoff, cutoff);
    const client = { rpc } as unknown as Pick<SupabaseClient, 'rpc'>;
    for (const data of [
      { ...inactive, prepared_from: undefined },
      { ...inactive, required_from: cutoff },
      { ...inactive, required_from: '2026-12-07', prepared_from: '2026-12-07' },
      { ...inactive, observed_at: '2026-12-06T08:00:00Z' },
      { ...inactive, editorial: { ...row(), prepared_snapshot: {} } },
    ]) {
      rpc.mockResolvedValueOnce({ data, error: null });
      await expect(source(date)).rejects.toThrow('Unable to read authoritative Daily puzzle.');
    }
    const advanced = createAuthoritativeOriginalPrimarySource(client, select, () => cutoff, cutoff, cutoff);
    rpc.mockResolvedValueOnce({ data: inactive, error: null });
    await expect(advanced(date)).rejects.toThrow('Unable to read authoritative Daily puzzle.');
    rpc.mockResolvedValueOnce({ data: inactive, error: null });
    const id = createEditorialDailyPuzzleId(date, ids);
    await expect(readMarkedOriginalPrimary(client, date, id, () => cutoff, cutoff, cutoff))
      .rejects.toThrow('Unable to read authoritative Daily puzzle.');
    expect(select).not.toHaveBeenCalled();
  });

  it('reads the same frozen puzzle at release and on replay without a release write', async () => {
    const data = response();
    const live = await fixture(data).source(date);
    const snapshot = captureOriginalPrimary(live, 'points-v4');
    const clues = structuredClone(snapshot.clueSnapshot);
    Object.assign(clues.pitches[0]!, { hintValues: ['frozen-before-release', ...clues.pitches[0]!.hintValues.slice(1)] });
    const prepared = { ...snapshot, clueSnapshot: clues, schemaVersion: 1, editorialRevision: data.editorial.revision,
      preparedAt: before };
    const row = { ...data.editorial, prepared_snapshot: prepared };
    const { rpc, select, source } = fixture({ ...data, editorial: row }, date, date);
    const today = await source(date);
    expect(today.id).toBe(live.id);
    expect(today.originalPrimarySealed).toBe(true);
    expect(Object.values(today.pitches[0]!.hints)).toContain('frozen-before-release');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(select).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: { ...data, editorial: row, required_from: date, prepared_from: date,
      observed_at: '2026-12-06T12:00:00Z' }, error: null });
    const client = { rpc } as unknown as Pick<SupabaseClient, 'rpc'>;
    expect(await readMarkedOriginalPrimary(client, date, live.id, () => '2026-12-06', date, date)).toEqual(today);
    expect(rpc).toHaveBeenCalledTimes(2);
    for (const bad of [null, { ...prepared, editorialRevision: 9 },
      { ...prepared, preparedAt: observed }, { ...prepared, puzzleId: 'wrong' }]) {
      const broken = fixture({ ...data, editorial: { ...row, prepared_snapshot: bad } }, date, date);
      await expect(broken.source(date)).rejects.toThrow();
      expect(broken.rpc).toHaveBeenCalledTimes(1);
    }
    const mismatch = fixture({ ...data, editorial: row }, date, date);
    mismatch.rpc.mockResolvedValueOnce({ data: { ...data, editorial: row, required_from: date, prepared_from: null }, error: null });
    await expect(mismatch.source(date)).rejects.toThrow();
    expect(mismatch.rpc).toHaveBeenCalledTimes(1);
  });
});

it('prepares the exact proposed editorial revision and clears preparation for a draft', async () => {
  const data = response();
  const record = decodeDailyPuzzleRow(data.editorial);
  const env = { ORIGINAL_PRIMARY_RELEASE_MODE: 'prepared', ORIGINAL_PRIMARY_REQUIRED_FROM: date,
    ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED: 'true' };
  const live = await fixture(data).source(date);
  const expected = captureOriginalPrimary(live, 'points-v4');
  const fields = await prepareOriginalPrimaryFields(record, env, () => '2026-12-04');
  expect(fields).toEqual({ prepared_snapshot: { ...expected, schemaVersion: 1, editorialRevision: record.revision } });
  expect(fields.prepared_snapshot).not.toHaveProperty('preparedAt');
  expect(await prepareOriginalPrimaryFields({ ...record, status: 'draft' }, env, () => '2026-12-04'))
    .toEqual({ prepared_snapshot: null });
  expect(await prepareOriginalPrimaryFields(record, {}, () => date)).toEqual({});
  await expect(prepareOriginalPrimaryFields(record, env, () => date)).rejects.toThrow();
});

it('Discover identity never triggers release or returns unfrozen primary metadata', async () => {
  const { rpc } = fixture(response(), date);
  const client = { rpc } as unknown as Pick<SupabaseClient, 'rpc'>;
  expect(await readCurrentFrozenPrimaryIdentity(client, date, undefined, () => date, date, null)).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith('read_authoritative_original_primary', { p_date: date });
  const { data, live } = await sealedResponse();
  rpc.mockResolvedValueOnce({ data: { ...data, required_from: date, prepared_from: null }, error: null });
  expect(await readCurrentFrozenPrimaryIdentity(client, date, undefined, () => date, date, null)).toEqual({
    puzzleId: live.id, puzzleDate: date, puzzleNumber: getDailyPuzzleNumber(date),
  });
  expect(rpc).toHaveBeenCalledTimes(2);
});

it('only signals a confirmed gap for today, including a draft without a snapshot', async () => {
  const { MissingPreparedDaily } = await import('./missingPreparedDaily');
  for (const editorial of [null, { ...row(), status: 'draft', scheduled_by: null, scheduled_at: null, prepared_snapshot: null }]) {
    const { source, select, rpc } = fixture({ ...response(), editorial }, date, date);
    await expect(source(date)).rejects.toBeInstanceOf(MissingPreparedDaily);
    expect(select).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
  }
  await expect(fixture(response(), date, date).source(date)).rejects.not.toBeInstanceOf(MissingPreparedDaily);
});
