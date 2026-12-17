import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const mock = vi.hoisted(() => ({ completed: vi.fn(), puzzle: vi.fn(), db: vi.fn(), enabled: vi.fn() }));
vi.mock('../serverAuthoritativeOriginalPrimary', () => ({ readCurrentFrozenPrimaryIdentity: mock.puzzle }));
vi.mock('../originalPrimaryReadAvailability', () => ({ isAuthoritativeOriginalPrimaryReadEnabled: () => true }));
vi.mock('../serverSupabaseClient', () => ({ createServerSupabaseClient: mock.db }));
vi.mock('../supabaseDailyNineComparisonRepository', () => ({ createSupabaseDailyNineComparisonRepository: () => ({}) }));
vi.mock('@initial-baseball/daily', () => ({ createDailyNineComparisonService: () => ({ getCompletedGames: mock.completed }) }));
vi.mock('../serverOfficialDailyEditionChoice', () => ({ getOfficialDailyEditionPlayMode: (row: { competitionMode?: string }) => row.competitionMode === 'ranked' ? 'ranked' : 'practice' }));
vi.mock('../dailyNineComparisonHttp', () => ({ isDailyNineComparisonReadApiEnabled: mock.enabled }));
import { readDiscoverMetrics } from './serverDiscoverMetrics';
import type { UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';
const date = '2026-12-16';
const id = 'daily-2026-12-16-editorial-12345678';
const ranked = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
const practice = 'daily-ed-v1-6077ee21-9370-4cf3-aa21-74c50b485591';
const page: UnifiedArchivePage = { dates: [{ puzzleDate: date, editions: [
  { kind: 'current-primary', puzzleDate: date, puzzleNumber: 234, editionNumber: 1, title: 'Daily Nine (All Eras)', puzzleId: null },
  { kind: 'official-secondary', puzzleDate: date, puzzleNumber: 234, editionNumber: 2, title: 'Named', puzzleId: ranked, competitionMode: 'ranked' },
  { kind: 'official-secondary', puzzleDate: date, puzzleNumber: 234, editionNumber: 3, title: 'Practice', puzzleId: practice, competitionMode: 'legacy-practice' },
] }], nextCursor: null };

describe('Discover aggregate read', () => {
  it('uses current authoritative identity and exact ranked cohorts, exposes only scalar metrics', async () => {
    mock.enabled.mockReturnValue(true);
    mock.puzzle.mockResolvedValue({ puzzleId: id, puzzleDate: date, puzzleNumber: 234 });
    mock.completed.mockImplementation(async ({puzzleId}) => ({completedGameCount: puzzleId === id ? 1 : 0,
      averageTotalPoints: puzzleId === id ? 12 : null, scoreHistogram: [1], private: 'hidden'}));
    expect(await readDiscoverMetrics(page)).toEqual({currentIdentity:{puzzleId:id,puzzleDate:date,puzzleNumber:234},
      byPuzzleId:{[id]:{plays:1,average:12},[ranked]:{plays:0,average:null}}});
    expect(mock.completed.mock.calls.map(([k]) => k.puzzleId)).not.toContain(practice);
    expect(mock.completed).toHaveBeenCalledWith({puzzleId: ranked,puzzleDate:date,puzzleNumber:234,rulesetVersion:'points-v4'});
  });
  it('keeps navigation available on a metrics failure and does not fake zero results', async () => {
    mock.completed.mockRejectedValue(new Error('provider private'));
    expect((await readDiscoverMetrics(page)).byPuzzleId).toEqual({});
  });
  it('bounds a stalled identity read and retains other completed aggregates', async () => {
    vi.useFakeTimers();
    try {
      mock.enabled.mockReturnValue(true);
      let identitySignal: AbortSignal | undefined;
      mock.puzzle.mockImplementation((_db, _date, signal: AbortSignal) => {
        identitySignal = signal;
        return new Promise(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }));
      });
      mock.completed.mockResolvedValue({ completedGameCount: 2, averageTotalPoints: 20 });
      const pending = readDiscoverMetrics(page);
      await vi.advanceTimersByTimeAsync(2500);
      expect(await pending).toEqual({ byPuzzleId: { [ranked]: { plays: 2, average: 20 } } });
      expect(identitySignal?.aborted).toBe(true);
    } finally { vi.useRealTimers(); }
  });
});
