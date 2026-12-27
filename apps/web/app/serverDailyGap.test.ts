import { beforeEach, expect, it, vi } from 'vitest';
import { readAdminToday } from './serverAdminToday';
import { latestDailyReplay } from './serverDailyGapReplay';
import { MissingPreparedDaily } from './missingPreparedDaily';

const date = '2027-01-05';
const past = '2027-01-02';
const id = 'daily-' + past + '-editorial-abcdef01';
const mocks = vi.hoisted(() => ({
  source: vi.fn(), list: vi.fn(), enabled: vi.fn(), cutoff: vi.fn(), history: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('./serverSupabaseClient', () => ({ createServerSupabaseClient: () => ({}) }));
vi.mock('./serverLegacyPrimaryDailyArchiveCatalog', () => ({ listPrivateLegacyPrimaryDailyPublications: mocks.list }));
vi.mock('./serverOfficialDailyArchiveSection', () => ({ isOriginalPrimaryArchiveReplayVisible: mocks.enabled }));
vi.mock('./forwardPrimaryPolicy', () => ({ requiredPreparedPrimaryStart: mocks.cutoff }));
vi.mock('./getPacificDailyDateString', () => ({ getPacificDailyDateString: () => date }));
vi.mock('./serverAuthoritativeOriginalPrimary', () => ({ createAuthoritativeOriginalPrimarySource: () => mocks.source }));
vi.mock('./canonicalDailyPlayerLookup', () => ({ getCanonicalDailyPlayer: () => null }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.enabled.mockReturnValue(true);
  mocks.cutoff.mockReturnValue(date);
});

it('uses the exact previous replay, including after consecutive gaps', async () => {
  mocks.list.mockResolvedValue({ publications: [{ puzzleDate: past, sealedPrimaryPuzzleId: id }] });
  expect(await latestDailyReplay(date)).toEqual({ date: past, path: '/archive/original/' + past + '/' + id });
  expect(mocks.list).toHaveBeenCalledWith({}, { pageSize: 1 }, expect.any(Date), true,
    { order: 'newest' }, expect.any(AbortSignal));
});

it('never advertises disabled, failed, unverified, current or future replays', async () => {
  mocks.enabled.mockReturnValueOnce(false);
  expect(await latestDailyReplay(date)).toBeNull();
  expect(mocks.list).not.toHaveBeenCalled();
  mocks.list.mockRejectedValueOnce(new Error('timeout'));
  expect(await latestDailyReplay(date)).toBeNull();
  for (const row of [{ puzzleDate: past }, ...[date, '2027-01-06'].map(puzzleDate =>
    ({ puzzleDate, sealedPrimaryPuzzleId: id }))]) {
    mocks.list.mockResolvedValue({ publications: [row] });
    expect(await latestDailyReplay(date)).toBeNull();
  }
});

it('distinguishes missing, unverified, and recovered admin states without substitutes', async () => {
  const workflow = { getHistory: mocks.history };
  mocks.source.mockRejectedValueOnce(new MissingPreparedDaily(date))
    .mockRejectedValueOnce(new Error('invalid snapshot'))
    .mockResolvedValueOnce({ puzzleDate: date, originalPrimarySealed: true, puzzleNumber: 254,
      status: 'scheduled', pitches: [{ pitchNumber: 1, player: { displayName: 'Test player' } }] });
  expect(await readAdminToday(date, workflow)).toMatchObject({ status: 'missing', players: [] });
  expect(await readAdminToday(date, workflow)).toMatchObject({ status: 'unverified', players: [] });
  expect(await readAdminToday(date, workflow)).toMatchObject({ status: 'scheduled',
    players: [{ slot: 1, displayName: 'Test player' }] });
  expect(mocks.history).not.toHaveBeenCalled();
  mocks.history.mockResolvedValue([{ status: 'fallback' }]);
  expect(await readAdminToday(past, workflow)).toMatchObject({ status: 'fallback' });
});
