import { afterEach, describe, expect, it, vi } from 'vitest';
import { automaticDailyLeaderboardCutover, dailyLeaderboardNamingPaused } from './dailyAnonymousLeaderboardPolicy';
afterEach(() => vi.unstubAllEnvs());
import {
  createDailyNineLeaderboardService,
  type DailyNineLeaderboardRepository,
  type LeaderboardIdentity,
} from './dailyNineLeaderboardService';

const IDENTITY: LeaderboardIdentity = {
  puzzleId: 'daily-2026-10-08-editorial-v1',
  puzzleDate: '2026-10-08',
  puzzleNumber: 165,
  rulesetVersion: 'points-v4',
};

function fakeRepository(): DailyNineLeaderboardRepository {
  return {
    findCompletion: vi.fn().mockResolvedValue({ ...IDENTITY, submissionId: 'attempt1' }),
    insertName: vi.fn().mockResolvedValue('created'),
    read: vi.fn().mockResolvedValue([
      { displayName: 'Alice', points: 35.5, rank: 1, isOwnEntry: false, totalEntries: 12 },
      { displayName: 'Bob', points: 35.5, rank: 1, isOwnEntry: false, totalEntries: 12 },
      { displayName: 'Chris', points: 34, rank: 3, isOwnEntry: true, totalEntries: 12 },
    ]),
  };
}

describe('Daily Nine leaderboard submission and read orchestration', () => {
  it('reads one exact points-v4 puzzle and keeps proper tied ranks', async () => {
    const repo = fakeRepository();
    const service = createDailyNineLeaderboardService(repo);
    await expect(service.read(IDENTITY)).resolves.toEqual({
      ok: true,
      value: {
        totalEntries: 12,
        leaders: [
          { displayName: 'Alice', points: 35.5, rank: 1 },
          { displayName: 'Bob', points: 35.5, rank: 1 },
          { displayName: 'Chris', points: 34, rank: 3 },
        ],
        ownEntry: { displayName: 'Chris', points: 34, rank: 3 },
      },
    });
    expect(repo.read).toHaveBeenCalledWith(IDENTITY, null);
  });

  it('requires a valid name and a pre-existing completed result before naming', async () => {
    const repo = fakeRepository();
    const service = createDailyNineLeaderboardService(repo);
    await expect(service.submit({ submissionId: 'attempt1', displayName: ' \n ' }))
      .resolves.toEqual({ ok: false, error: 'invalid_request' });
    await expect(service.submit({ submissionId: 'attempt1', displayName: '  Yoni  ' }))
      .resolves.toMatchObject({ ok: true });
    expect(repo.insertName).toHaveBeenCalledWith('attempt1', 'Yoni');
    expect(repo.read).toHaveBeenCalledWith(IDENTITY, 'attempt1');
  });

  it('rejects unsupported history and rejects missing or conflicting first-write names', async () => {
    const repo = fakeRepository();
    const service = createDailyNineLeaderboardService(repo);
    vi.mocked(repo.findCompletion).mockResolvedValueOnce(null);
    await expect(service.submit({ submissionId: 'attempt1', displayName: 'Yoni' }))
      .resolves.toEqual({ ok: false, error: 'not_eligible' });
    vi.mocked(repo.findCompletion).mockResolvedValueOnce({
      ...IDENTITY, puzzleId: 'archive-beta-v1-daily-20', submissionId: 'attempt1',
    });
    await expect(service.submit({ submissionId: 'attempt1', displayName: 'Yoni' }))
      .resolves.toEqual({ ok: false, error: 'not_eligible' });
    vi.mocked(repo.findCompletion).mockResolvedValueOnce({
      ...IDENTITY, puzzleId: 'permanent-v1-daily-5', submissionId: 'attempt1',
    });
    await expect(service.submit({ submissionId: 'attempt1', displayName: 'Yoni' }))
      .resolves.toMatchObject({ ok: true });
        vi.mocked(repo.insertName).mockResolvedValueOnce('conflict');
    await expect(service.submit({ submissionId: 'attempt1', displayName: 'Yoni' }))
      .resolves.toEqual({ ok: false, error: 'name_conflict' });
  });

  it.each([
    'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08',
    'daily-ed-v2-unknown-future-type',
    'daily-ed-unknown-reserved-type',
  ])('blocks reserved secondary identity %s for reads, naming and personal rank', async editionId => {
    const repo = fakeRepository();
    const svc = createDailyNineLeaderboardService(repo);
    await expect(svc.read({ ...IDENTITY, puzzleId: editionId }))
      .resolves.toEqual({ ok: false, error: 'invalid_request' });
    expect(repo.read).not.toHaveBeenCalled();
    expect(repo.findCompletion).not.toHaveBeenCalled();
    vi.mocked(repo.findCompletion).mockResolvedValue({
      ...IDENTITY, puzzleId: editionId, submissionId: 'attempt1',
    });
    await expect(svc.submit({ submissionId: 'attempt1', displayName: 'Yoni' }))
      .resolves.toEqual({ ok: false, error: 'not_eligible' });
    await expect(svc.rank({ submissionId: 'attempt1' }))
      .resolves.toEqual({ ok: false, error: 'not_eligible' });
    expect(repo.insertName).not.toHaveBeenCalled();
    expect(repo.read).not.toHaveBeenCalled();
  });

  it('reads personal rank only through an explicit submission ID, without exposing IDs', async () => {
    const repo = fakeRepository();
    vi.mocked(repo.read).mockResolvedValueOnce([
      { displayName: 'Alice', points: 36, rank: 1, isOwnEntry: false, totalEntries: 150 },
      { displayName: 'Me', points: 10, rank: 48, isOwnEntry: true, totalEntries: 150 },
    ]);
    const result = await createDailyNineLeaderboardService(repo).rank({ submissionId: 'attempt1' });
    expect(result).toMatchObject({ ok: true, value: { ownEntry: { rank: 48 } } });
    expect(JSON.stringify(result)).not.toContain('attempt1');
  });

  it('enables only valid forward cutovers and preserves default-off behavior', () => {
    for (const cutoff of [undefined, '', '2026-02-30', '2026-10-09']) {
      expect(automaticDailyLeaderboardCutover(IDENTITY.puzzleDate, { DAILY_ANONYMOUS_LEADERBOARD_FROM: cutoff })).toBeNull();
    }
    expect(automaticDailyLeaderboardCutover(IDENTITY.puzzleDate, { DAILY_ANONYMOUS_LEADERBOARD_FROM: '2026-10-08' })).toBe('2026-10-08');
  });

  it('returns anonymous own rank without a stored name and blocks naming an ineligible result', async () => {
    vi.stubEnv('DAILY_ANONYMOUS_LEADERBOARD_FROM', IDENTITY.puzzleDate);
    const repo = fakeRepository();
    const svc = createDailyNineLeaderboardService(repo);
    const anonymous = { displayName: 'Anonymous', points: 12, rank: 11, isOwnEntry: true, totalEntries: 11, hasStoredName: false };
    vi.mocked(repo.read).mockResolvedValueOnce([anonymous]);
    await expect(svc.rank({ submissionId: 'attempt1' })).resolves.toMatchObject({ ok: true, value: { automaticEntries: true, ownEntry: { hasStoredName: false, rank: 11 } } });
    vi.mocked(repo.read).mockResolvedValueOnce([]);
    await expect(svc.submit({ submissionId: 'attempt1', displayName: 'Anonymous' })).resolves.toEqual({ ok: false, error: 'not_eligible' });
    expect(repo.insertName).not.toHaveBeenCalled();
    vi.mocked(repo.read).mockResolvedValueOnce([anonymous]).mockResolvedValueOnce([{ ...anonymous, hasStoredName: true }]);
    await expect(svc.submit({ submissionId: 'attempt1', displayName: 'Anonymous' })).resolves.toMatchObject({ ok: true, value: { ownEntry: { displayName: 'Anonymous', hasStoredName: true } } });
  });

  it('keeps the forward cutoff during read rollback and pauses affected naming, not older dates', async () => {
    vi.stubEnv('DAILY_ANONYMOUS_LEADERBOARD_FROM', IDENTITY.puzzleDate);
    vi.stubEnv('DAILY_ANONYMOUS_LEADERBOARD_READ_ROLLBACK', 'true');
    expect(automaticDailyLeaderboardCutover(IDENTITY.puzzleDate)).toBeNull();
    expect(dailyLeaderboardNamingPaused('2026-10-07')).toBe(false);
    expect(dailyLeaderboardNamingPaused(IDENTITY.puzzleDate)).toBe(true);
    expect(dailyLeaderboardNamingPaused('2026-10-09')).toBe(true);
    const repo = fakeRepository();
    const svc = createDailyNineLeaderboardService(repo);
    await expect(svc.read(IDENTITY)).resolves.toMatchObject({ ok: true, value: { namingPaused: true } });
    await expect(svc.rank({ submissionId: 'attempt1' })).resolves.toMatchObject({ ok: true, value: { namingPaused: true } });
    await expect(svc.submit({ submissionId: 'attempt1', displayName: 'Player' })).resolves.toEqual({ ok: false, error: 'not_eligible' });
    expect(repo.insertName).not.toHaveBeenCalled();
    vi.mocked(repo.findCompletion).mockResolvedValueOnce({ ...IDENTITY, puzzleDate: '2026-10-07', submissionId: 'attempt1' });
    await expect(svc.submit({ submissionId: 'attempt1', displayName: 'Player' })).resolves.toMatchObject({ ok: true });
    expect(repo.insertName).toHaveBeenCalledTimes(1);
    vi.stubEnv('DAILY_ANONYMOUS_LEADERBOARD_FROM', '');
    expect(dailyLeaderboardNamingPaused('2026-10-07')).toBe(true);
  });

  it('rejects invalid puzzle identity and hides non-v4 data', async () => {
    const repo = fakeRepository();
    const svc = createDailyNineLeaderboardService(repo);
    await expect(svc.read({ ...IDENTITY, puzzleDate: '2026-02-30' }))
      .resolves.toEqual({ ok: false, error: 'invalid_request' });
    await expect(svc.read({ ...IDENTITY, rulesetVersion: 'classic-inning-v1' }))
      .resolves.toEqual({ ok: false, error: 'invalid_request' });
    expect(repo.read).not.toHaveBeenCalled();
  });
});

describe('signed cohort legacy writer fence', () => {
  it('rejects legacy readers and bearer-by-ID naming or ranking for signed results', async () => {
    const scope = { ...IDENTITY, puzzleId: 'daily-2026-10-08-editorial-abcdef01' };
    vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM', scope.puzzleDate);
    const repo = fakeRepository(), service = createDailyNineLeaderboardService(repo);
    expect(await service.read(scope)).toEqual({ ok: false, error: 'invalid_request' });
    vi.mocked(repo.findCompletion).mockResolvedValue({ ...scope, submissionId: 'attempt1' });
    expect(await service.rank({ submissionId: 'attempt1' })).toEqual({ ok: false, error: 'not_eligible' });
    expect(await service.submit({ submissionId: 'attempt1', displayName: 'Name' })).toEqual({ ok: false, error: 'not_eligible' });
    vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM', '');
    vi.mocked(repo.findCompletion).mockResolvedValue({ ...scope, submissionId: 'primary-signed-test' });
    expect(await service.rank({ submissionId: 'primary-signed-test' })).toEqual({ ok: false, error: 'not_eligible' });
    expect(repo.read).not.toHaveBeenCalled();
    expect(repo.insertName).not.toHaveBeenCalled();
  });
});
