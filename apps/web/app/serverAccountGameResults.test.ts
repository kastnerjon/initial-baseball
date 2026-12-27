import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
vi.mock('server-only', () => ({}));
import { isValidAccountResultsCursor, listVerifiedAccountGameResults } from './serverAccountGameResults';
const owner = '123e4567-e89b-42d3-a456-426614174099';
const attempt = '123e4567-e89b-42d3-a456-426614174098';
const date = '2026-12-22';
const at = date + 'T12:00:00.123456+00:00';
const facts = ['HR','HR','3B','3B','2B','2B','BB','K','K'].map((outcome, i) => ({
  pitchNumber: i + 1, initials: 'AB', outcome, hintsRevealed: [0,0,1,1,2,2,4,0,0][i],
  wrongGuesses: 0, resolution: outcome === 'K' ? 'give_up' : 'correct', hiddenAnswer: 'DO NOT PROJECT',
}));
const totals = { history_games: 2, history_points: 22.5, history_maximum_points: 40, history_at_bats: 10, history_strikeouts: 2 };
const primary = { ...totals, result_source: 'primary_signed', result_id: 'primary-signed-' + attempt,
  lineup_id: 'daily-' + date + '-editorial-abcdef01', lineup_date: date, lineup_title: 'Daily Nine', lineup_number: 241,
  ruleset_version: 'points-v4', recorded_at: at, points: '18.5', maximum_points: 36,
  lineup_length: 9, strikeouts: 2, strike_limit: 3, terminal_facts: facts, population_admitted: false, account_id: owner };
const custom = { ...primary, result_source: 'custom_v2', result_id: attempt,
  lineup_id: 'custom-lineup-v2-' + attempt, lineup_date: null, lineup_title: 'Fixture Custom', lineup_number: null,
  points: 4, maximum_points: 4, lineup_length: 1, strikeouts: 0, strike_limit: 2,
  terminal_facts: [facts[0]], population_admitted: true };
function db(data: unknown, error: unknown = null) {
  const rpc = vi.fn(async () => ({ data, error }));
  return { rpc, client: { rpc } as unknown as Pick<SupabaseClient, 'rpc'> };
}
describe('shared account game history', () => {
  it('normalizes both authorities, returns lifetime totals, and never forwards private fields', async () => {
    const x = db([primary, custom]);
    const result = await listVerifiedAccountGameResults(x.client, owner, null);
    expect(result.results).toMatchObject([
      { resultKey: 'primary_signed:' + primary.result_id, lineupId: primary.lineup_id, lineupTitle: 'Daily Nine', lineupNumber: 241,
        lineupDate: date, rulesetVersion: 'points-v4', recordedAt: at, points: 18.5,
        maximumPoints: 36, lineupLength: 9, strikeouts: 2, populationAdmitted: false },
      { resultKey: 'custom_v2:' + attempt, lineupId: custom.lineup_id, lineupTitle: 'Fixture Custom', lineupNumber: null,
        lineupDate: null, rulesetVersion: 'points-v4', recordedAt: at, points: 4,
        maximumPoints: 4, lineupLength: 1, strikeouts: 0, populationAdmitted: true },
    ]);
    expect(result.results[0]?.atBats.map(f => f.score)).toEqual([4,4,3,3,2,2,0.5,0,0]);
    expect(result.results[1]?.atBats).toHaveLength(1);
    expect(result.stats).toEqual({ games: 2, points: 22.5, maximumPoints: 40, atBats: 10, strikeouts: 2 });
    expect(JSON.stringify(result)).not.toContain(owner);
    expect(JSON.stringify(result)).not.toContain('DO NOT PROJECT');
    expect(result.nextCursor).toBeNull();
    expect(x.rpc).toHaveBeenCalledWith('read_account_game_results_v1',
      { p_account_id: owner, p_before_at: null, p_before_source: null, p_before_result_id: null });
  });
  it('retains a verified duplicate Custom score privately, outside competitive admission', async () => {
    const x = db([{ ...custom, population_admitted: false }]);
    const result = await listVerifiedAccountGameResults(x.client, owner, null);
    expect(result.results[0]).toMatchObject({ lineupId: custom.lineup_id, points: 4, populationAdmitted: false });
  });
  it('uses bounded compound keyset paging without truncating timestamps or lifetime totals', async () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({ ...custom, history_games: 51,
      history_points: 204, history_maximum_points: 204, history_at_bats: 51, history_strikeouts: 0,
      result_id: attempt.slice(0, -2) + (99 - i).toString().padStart(2, '0') }));
    const x = db(rows);
    const page = await listVerifiedAccountGameResults(x.client, owner, null);
    expect(page.results).toHaveLength(50);
    expect(page.stats.games).toBe(51);
    expect(page.nextCursor).toBe(at + '|custom_v2|' + rows[49]!.result_id);
    expect(isValidAccountResultsCursor(page.nextCursor)).toBe(true);
    await listVerifiedAccountGameResults(x.client, owner, page.nextCursor);
    expect(x.rpc).toHaveBeenLastCalledWith('read_account_game_results_v1',
      { p_account_id: owner, p_before_at: at, p_before_source: 'custom_v2', p_before_result_id: rows[49]!.result_id });
  });
  it('rejects malformed rows, forged facts, inconsistent totals, invalid scope/cursor and private errors', async () => {
    for (const row of [{ ...primary, points: 37 }, { ...primary, lineup_date: null },
      { ...primary, result_source: 'unknown' },
      { ...primary, points: 19 }, { ...primary, terminal_facts: facts.slice(0,8) },
      { ...primary, history_maximum_points: 39 }]) {
      await expect(listVerifiedAccountGameResults(db([row]).client, owner, null)).rejects.toThrow('Account results unavailable.');
    }
    const x = db([]);
    await expect(listVerifiedAccountGameResults(x.client, owner, 'bogus')).rejects.toThrow();
    await expect(listVerifiedAccountGameResults(x.client, 'invalid', null)).rejects.toThrow();
    expect(x.rpc).not.toHaveBeenCalled();
    await expect(listVerifiedAccountGameResults(db(null, { message: 'PRIVATE SQL' }).client, owner, null))
      .rejects.toThrow('Account results unavailable.');
    await expect(listVerifiedAccountGameResults(x.client, owner, null)).resolves.toEqual({
      results: [], nextCursor: null, stats: { games: 0, points: 0, maximumPoints: 0, atBats: 0, strikeouts: 0 },
    });
  });
});

vi.mock('./canonicalDailyPlayerLookup', () => ({
  getCanonicalDailyPlayer: (id: string) => id === 'private-id' ? { mainDecade: '1990s' } : null,
}));
describe('account score insights', () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  const game = { ...custom, rank: { place: 2, total: 5, secret: 'private' },
    history_games: 5, history_points: 57.5, history_maximum_points: 100,
    history_at_bats: 25, history_strikeouts: 6 };
  const insights = {
    rows: [game], avgPercentile: 75, comparedGames: 1,
    groups: [
      { decade: '2000s', playerId: null, ab: 10, points: 20, guessed: 6 },
      { decade: '2010s', playerId: null, ab: 4, points: 16, guessed: 4 },
      { decade: '1990s', playerId: null, ab: 9, points: 20, guessed: 7 },
      { decade: null, playerId: 'private-id', ab: 1, points: 0.5, guessed: 1 },
      { decade: null, playerId: 'unresolved', ab: 1, points: 1, guessed: 1 },
    ],
  };
  it('combines issued and canonical decades privately, ranks reliable samples first and projects only public fields', async () => {
    vi.stubEnv('DAILY_NINE_COMPARISON_READS_DISABLED', 'true');
    vi.stubEnv('CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED', 'true');
    const x = db(insights);
    const result = await listVerifiedAccountGameResults(x.client, owner, null);
    expect(x.rpc).toHaveBeenCalledTimes(1);
    expect(x.rpc).toHaveBeenCalledWith('read_account_game_insights_v1', {
      p_account_id: owner, p_before_at: null, p_before_source: null, p_before_result_id: null,
      p_daily: false, p_custom: true,
    });
    expect(result.stats.insights).toEqual({ avgPercentile: 75, comparedGames: 1, eras: [
      { decade: '1990s', ab: 10, points: 20.5, guessed: 8 },
      { decade: '2000s', ab: 10, points: 20, guessed: 6 },
      { decade: '2010s', ab: 4, points: 16, guessed: 4 },
    ] });
    expect(result.results[0]?.rank).toEqual({ place: 2, total: 5 });
    expect(JSON.stringify(result)).not.toMatch(/private|playerId|unresolved|DO NOT PROJECT/);
  });
  it('preserves zero percentile and distinguishes no peer data', async () => {
    vi.stubEnv('DAILY_NINE_COMPARISON_READS_DISABLED', 'false');
    vi.stubEnv('CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED', 'false');
    for (const pct of [null, 0]) {
      const x = db({ rows: [primary], groups: [], avgPercentile: pct, comparedGames: pct === null ? 0 : 1 });
      const result = await listVerifiedAccountGameResults(x.client, owner, null);
      expect(result.stats.insights?.avgPercentile).toBe(pct);
      expect(x.rpc).toHaveBeenCalledWith('read_account_game_insights_v1',
        expect.objectContaining({ p_daily: true, p_custom: false }));
    }
  });
  it('falls back to plain verified history on missing migration or invalid insights', async () => {
    for (const bad of [null, { ...insights, avgPercentile: 101 }, { ...insights, comparedGames: 0 },
      { ...insights, rows: [{ ...game, population_admitted: false }] },
      { ...insights, rows: [{ ...game, rank: { place: 6, total: 5 } }] },
      { ...insights, groups: [{ decade: '2020s', ab: 1, guessed: 1, points: 5 }] }]) {
      const x = db([custom]);
      x.rpc.mockResolvedValueOnce({ data: bad, error: bad ? null : { message: 'missing function' } });
      const page = await listVerifiedAccountGameResults(x.client, owner, null);
      expect(x.rpc).toHaveBeenCalledTimes(2);
      expect(page.results[0]?.points).toBe(4);
      expect(page.results[0]?.rank).toBeUndefined();
      expect(page.stats.insights).toBeUndefined();
    }
  });
});
