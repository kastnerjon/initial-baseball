import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const mock = vi.hoisted(() => ({ completed: vi.fn(), puzzle: vi.fn(), db: vi.fn(), enabled: vi.fn() }));
vi.mock('../serverCanonicalRuntime', () => ({ dailyRuntime: { getPublicPuzzle: mock.puzzle } }));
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
    mock.puzzle.mockResolvedValue({ id, puzzleDate: date, puzzleNumber: 234, pitches: ['private'] });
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
});
