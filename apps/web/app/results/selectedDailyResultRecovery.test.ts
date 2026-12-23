import { describe, expect, it, vi } from 'vitest';
import type { BrowserCompletedGame, BrowserCompletedGameHistory } from '../browserCompletedGameHistory';
import { isDailyResultCollectionEnabled } from '../dailyGameplayPersistenceAuthority';
import { matchesDailyResultSelection, retrySelectedDailyResult } from './selectedDailyResultRecovery';

const selection = { puzzleId: 'daily-2026-12-09-editorial-12345678', puzzleDate: '2026-12-09', puzzleNumber: 227 };
const game: BrowserCompletedGame = {
  ...selection, key: 'local-record', mode: 'Daily', rulesetVersion: 'points-v4', submissionStatus: 'pending',
  score: 3, maximum: 36, totalAtBats: 9, atBats: [],
};
function history(...games: BrowserCompletedGame[]): BrowserCompletedGameHistory {
  return { status: 'ready', games, unreadableRecords: 0 };
}
function dependencies() {
  return { eligible: isDailyResultCollectionEnabled, submit: vi.fn(async () => 'submitted' as const) };
}
describe('exact selected Daily scorecard recovery', () => {
  it('retries the exact existing record without creating a score or rebuilding from gameplay state', async () => {
    const deps = dependencies();
    expect(matchesDailyResultSelection(game, selection)).toBe(true);
    expect(await retrySelectedDailyResult(history({ ...game, puzzleId: 'sibling' }, game), selection, deps)).toBe(true);
    expect(deps.submit).toHaveBeenCalledTimes(1);
    expect(deps.submit).toHaveBeenCalledWith({
      puzzle: { id: selection.puzzleId, puzzleDate: selection.puzzleDate, puzzleNumber: selection.puzzleNumber },
      rulesetVersion: 'points-v4', completedAtBats: [],
    }, { allowCreate: false });
  });
  it('never retries siblings, mismatched mode/date/number/ruleset, terminal records, or non-selected history', async () => {
    const deps = dependencies();
    const mismatches: Partial<BrowserCompletedGame>[] = [
      { puzzleId: 'sibling' }, { puzzleDate: '2026-12-10' }, { puzzleNumber: 228 }, { mode: 'Archive' },
      { rulesetVersion: 'points-v3' }, { submissionStatus: 'submitted' }, { submissionStatus: 'conflict' }, { signedPrimary: true },
      { submissionStatus: 'rejected' },
    ];
    for (const mismatch of mismatches) {
      expect(await retrySelectedDailyResult(history({ ...game, ...mismatch }), selection, deps)).toBe(false);
    }
    expect(await retrySelectedDailyResult(history(game), null, deps)).toBe(false);
    expect(await retrySelectedDailyResult({ status: 'unavailable' }, selection, deps)).toBe(false);
    expect(deps.submit).not.toHaveBeenCalled();
  });
  it('does not route secondary editions into the legacy primary submission client', async () => {
    const deps = dependencies();
    const named = { ...game, puzzleId: 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08' };
    expect(await retrySelectedDailyResult(history(named), { ...selection, puzzleId: named.puzzleId }, deps)).toBe(false);
    expect(deps.submit).not.toHaveBeenCalled();
  });
});
