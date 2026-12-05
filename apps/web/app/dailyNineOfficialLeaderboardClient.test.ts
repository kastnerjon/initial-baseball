import { afterEach, describe, expect, it, vi } from 'vitest';
import { readOfficialDailyNineLeaderboard, submitOfficialDailyNineLeaderboardName } from './dailyNineLeaderboardClient';

const puzzle = { id: 'daily-ed-v1-12345678-1234-4234-8234-123456789012', puzzleDate: '2026-12-04' };
const path = '/api/daily/editions/' + puzzle.id + '/leaderboard';
const empty = { totalEntries: 0, leaders: [], ownEntry: null };
afterEach(() => vi.unstubAllGlobals());
describe('official Daily leaderboard client', () => {
  it('reads and names only under the exact-edition cookie path, without score or attempt data', async () => {
    const fetch = vi.fn().mockImplementation(async () => Response.json(empty));
    vi.stubGlobal('fetch', fetch);
    expect(await readOfficialDailyNineLeaderboard(puzzle)).toEqual(empty);
    expect(fetch).toHaveBeenLastCalledWith(path + '?date=2026-12-04&ruleset=points-v4', {
      cache: 'no-store', credentials: 'same-origin',
    });
    expect(await submitOfficialDailyNineLeaderboardName(puzzle, 'Player')).toEqual(empty);
    expect(fetch).toHaveBeenLastCalledWith(path, {
      method: 'POST', cache: 'no-store', credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ date: puzzle.puzzleDate, ruleset: 'points-v4', displayName: 'Player' }),
    });
  });
});
