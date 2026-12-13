import type { SupabaseClient } from '@supabase/supabase-js';
import type { DailyPuzzle, DailyPublicPuzzle } from '@initial-baseball/shared';
import { describe, expect, it, vi } from 'vitest';
import type { DailyBootstrap } from './dailyRuntimeContracts';

vi.mock('server-only', () => ({}));
import { loadOriginalPrimaryReplayBootstrap } from './serverOriginalPrimaryReplay';

const date = '2026-11-05';
const id = 'daily-' + date + '-editorial-12345678';
const env = {
  OFFICIAL_DAILY_EDITION_ARCHIVE_ENABLED: 'true',
  OFFICIAL_DAILY_EDITION_PRACTICE_UI_ENABLED: 'true',
  OFFICIAL_DAILY_EDITION_HTTP_ENABLED: 'true',
  OFFICIAL_DAILY_EDITION_PRIVATE_RUNTIME_ENABLED: 'true',
  ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED: 'true',
  ORIGINAL_PRIMARY_ARCHIVE_REPLAY_ENABLED: 'true',
};
function fixture() {
  const puzzle = { id, puzzleDate: date } as DailyPuzzle;
  const result: DailyBootstrap = { puzzle: { id, puzzleDate: date } as DailyPublicPuzzle,
    rulesetVersion: 'points-v4', progressionToken: 'fixture-token',
    hintBundle: { pitchNumber: 1, revealedCount: 0, hints: [], checkpoints: [] } };
  return { environment: env, today: () => '2026-11-06',
    createClient: vi.fn(() => ({} as SupabaseClient)),
    read: vi.fn(async () => puzzle as DailyPuzzle | null),
    bootstrap: vi.fn(async () => result), puzzle, result };
}

describe('original primary replay bootstrap admission', () => {
  it('denies every absent flag and malformed/future identity before database access', async () => {
    const f = fixture();
    for (const flag of Object.keys(env)) {
      expect(await loadOriginalPrimaryReplayBootstrap(date, id, { ...f, environment: { ...env, [flag]: 'false' } })).toBeNull();
    }
    for (const [d, i] of [['2026-11-07', 'daily-2026-11-07-editorial-12345678'],
      ['2026-02-30', 'daily-2026-02-30-editorial-12345678'], [date, 'archive-beta-v1-daily-193'],
      [date, 'daily-2026-11-04-editorial-12345678'], [date, 'daily-' + date]]) {
      expect(await loadOriginalPrimaryReplayBootstrap(d!, i!, f)).toBeNull();
    }
    expect(f.createClient).not.toHaveBeenCalled();
    expect(f.read).not.toHaveBeenCalled();
    expect(f.bootstrap).not.toHaveBeenCalled();
  });

  it('accepts the same released exact ID today and after rollover, but never an absent receipt', async () => {
    const f = fixture();
    expect(await loadOriginalPrimaryReplayBootstrap(date, id, { ...f, today: () => date })).toBe(f.result);
    expect(await loadOriginalPrimaryReplayBootstrap(date, id, f)).toBe(f.result);
    f.read.mockResolvedValueOnce(null);
    expect(await loadOriginalPrimaryReplayBootstrap(date, id, { ...f, today: () => date })).toBeNull();
  });

  it('uses the original puzzle and rejects absent and mismatched receipt or bootstrap', async () => {
    const f = fixture();
    expect(await loadOriginalPrimaryReplayBootstrap(date, id, f)).toBe(f.result);
    expect(f.bootstrap).toHaveBeenCalledWith(f.puzzle);
    f.bootstrap.mockClear();
    f.read.mockResolvedValueOnce(null);
    expect(await loadOriginalPrimaryReplayBootstrap(date, id, f)).toBeNull();
    f.read.mockResolvedValueOnce({ ...f.puzzle, id: 'wrong' });
    expect(await loadOriginalPrimaryReplayBootstrap(date, id, f)).toBeNull();
    expect(f.bootstrap).not.toHaveBeenCalled();
    f.bootstrap.mockResolvedValueOnce({ ...f.result, puzzle: { ...f.result.puzzle, id: 'wrong' } });
    await expect(loadOriginalPrimaryReplayBootstrap(date, id, f)).rejects.toThrow('Original Daily replay unavailable.');
  });
});
