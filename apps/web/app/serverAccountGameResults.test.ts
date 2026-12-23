import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
vi.mock('server-only', () => ({}));
import { isValidAccountResultsCursor, listVerifiedAccountGameResults } from './serverAccountGameResults';
const owner = '123e4567-e89b-42d3-a456-426614174099';
const attempt = '123e4567-e89b-42d3-a456-426614174098';
const date = '2026-12-22';
const at = date + 'T12:00:00.123456+00:00';
const primary = { result_source: 'primary_signed', result_id: 'primary-signed-' + attempt,
  lineup_id: 'daily-' + date + '-editorial-abcdef01', lineup_date: date,
  ruleset_version: 'points-v4', recorded_at: at, points: '18.5', maximum_points: 36,
  lineup_length: 9, strikeouts: 2, population_admitted: false, account_id: owner };
const custom = { ...primary, result_source: 'custom_v2', result_id: attempt,
  lineup_id: 'custom-lineup-v2-' + attempt, lineup_date: null, points: 4, maximum_points: 4,
  lineup_length: 1, strikeouts: 0, population_admitted: true };
function db(data: unknown, error: unknown = null) {
  const rpc = vi.fn(async () => ({ data, error }));
  return { rpc, client: { rpc } as unknown as Pick<SupabaseClient, 'rpc'> };
}
describe('shared account game history', () => {
  it('normalizes both authorities and never forwards private SQL fields', async () => {
    const x = db([primary, custom]);
    const result = await listVerifiedAccountGameResults(x.client, owner, null);
    expect(result.results).toEqual([
      { resultKey: 'primary_signed:' + primary.result_id, lineupId: primary.lineup_id,
        lineupDate: date, rulesetVersion: 'points-v4', recordedAt: at, points: 18.5,
        maximumPoints: 36, lineupLength: 9, strikeouts: 2, populationAdmitted: false },
      { resultKey: 'custom_v2:' + attempt, lineupId: custom.lineup_id, lineupDate: null,
        rulesetVersion: 'points-v4', recordedAt: at, points: 4, maximumPoints: 4,
        lineupLength: 1, strikeouts: 0, populationAdmitted: true },
    ]);
    expect(result.nextCursor).toBeNull();
    expect(x.rpc).toHaveBeenCalledWith('read_account_game_results_v1',
      { p_account_id: owner, p_before_at: null, p_before_source: null, p_before_result_id: null });
  });
  it('uses bounded compound keyset paging without truncating database timestamps', async () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({ ...custom,
      result_id: attempt.slice(0, -2) + (99 - i).toString().padStart(2, '0') }));
    const x = db(rows);
    const page = await listVerifiedAccountGameResults(x.client, owner, null);
    expect(page.results).toHaveLength(50);
    expect(page.nextCursor).toBe(at + '|custom_v2|' + rows[49]!.result_id);
    expect(isValidAccountResultsCursor(page.nextCursor)).toBe(true);
    await listVerifiedAccountGameResults(x.client, owner, page.nextCursor);
    expect(x.rpc).toHaveBeenLastCalledWith('read_account_game_results_v1',
      { p_account_id: owner, p_before_at: at, p_before_source: 'custom_v2', p_before_result_id: rows[49]!.result_id });
  });
  it('rejects malformed rows, invalid scope/cursor and private error text', async () => {
    for (const row of [{ ...primary, points: 37 }, { ...primary, lineup_date: null },
      { ...custom, population_admitted: false }, { ...primary, result_source: 'unknown' }]) {
      await expect(listVerifiedAccountGameResults(db([row]).client, owner, null)).rejects.toThrow('Account results unavailable.');
    }
    const x = db([]);
    await expect(listVerifiedAccountGameResults(x.client, owner, 'bogus')).rejects.toThrow();
    await expect(listVerifiedAccountGameResults(x.client, 'invalid', null)).rejects.toThrow();
    expect(x.rpc).not.toHaveBeenCalled();
    await expect(listVerifiedAccountGameResults(db(null, { message: 'PRIVATE SQL' }).client, owner, null))
      .rejects.toThrow('Account results unavailable.');
  });
});
