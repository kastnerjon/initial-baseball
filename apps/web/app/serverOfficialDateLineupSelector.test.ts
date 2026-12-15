import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ current: vi.fn(), past: vi.fn(), chooser: vi.fn(), archive: vi.fn() }));
vi.mock('./serverOfficialDailyEditionChoice', async (importOriginal) => ({
  ...await importOriginal<typeof import('./serverOfficialDailyEditionChoice')>(),
  isOfficialDailyEditionChooserVisible: m.chooser, readCurrentOfficialDailyEditionChoice: m.current,
}));
vi.mock('./serverOfficialDailyArchiveSection', () => ({ isOfficialDailyArchiveVisible: m.archive }));
vi.mock('./serverUnifiedOfficialDailyArchiveSection', () => ({ readPrivateOfficialDiscover: m.past }));
import { readOfficialDateLineupSelector } from './serverOfficialDateLineupSelector';
const today = '2026-12-07', past = '2026-12-06';
const NOW = new Date('2026-12-07T12:00:00Z');
const ID = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
const PRIMARY = 'daily-2026-12-06-editorial-12345678';
const named = (date: string) => ({ puzzleDate: date, puzzleId: ID, puzzleNumber: 225,
  editionNumber: 2, editionKey: 'retro', title: 'Retro' });
beforeEach(() => {
  vi.resetAllMocks(); m.chooser.mockReturnValue(true); m.archive.mockReturnValue(true);
  m.current.mockResolvedValue({ puzzleDate: today, editions: [named(today)], nextCursor: 2 });
});
describe('bounded same-day selector', () => {
  it('does not read gated, malformed, future or pre-library historical dates', async () => {
    m.chooser.mockReturnValue(false);
    expect(await readOfficialDateLineupSelector(today, { now: NOW })).toBeNull();
    m.chooser.mockReturnValue(true);
    for (const date of ['2026-12-08', '2026-02-30', '2026-12-05']) {
      expect(await readOfficialDateLineupSelector(date, { now: NOW })).toBeNull();
    }
    expect(m.current).not.toHaveBeenCalled(); expect(m.past).not.toHaveBeenCalled();
  });
  it('uses the today reader and retains the exact date on continuation', async () => {
    const page = await readOfficialDateLineupSelector(today, { now: NOW });
    expect(page?.choices.map(x => x.href)).toEqual(['/daily/main/'+today, '/daily/editions/'+ID+'?date='+today]);
    expect(page?.moreHref).toBe('/archive?date=2026-12-07&afterDate=2026-12-07&afterEdition=2');
    expect(m.current).toHaveBeenCalledWith({}, { now: NOW, signal: expect.any(AbortSignal) }); expect(m.past).not.toHaveBeenCalled();
    m.archive.mockReturnValue(false);
    expect((await readOfficialDateLineupSelector(today, { now: NOW }))?.moreHref)
      .toBe('/daily/editions?afterEdition=2&cursorDate=2026-12-07');
  });
  it('only links an exact marked past primary and released same-date siblings', async () => {
    m.past.mockResolvedValue({ dates: [{ puzzleDate: past, editions: [
      { kind: 'sealed-primary', puzzleDate: past, puzzleId: PRIMARY, puzzleNumber: 224, editionNumber: 1 },
      { ...named(past), kind: 'official-secondary', puzzleNumber: 224 },
    ] }], nextCursor: { puzzleDate: past, editionNumber: 2 } });
    const page = await readOfficialDateLineupSelector(past, { now: NOW });
    expect(page?.choices.map(x => x.href)).toEqual(['/archive/original/'+past+'/'+PRIMARY,
      '/daily/editions/'+ID+'?date='+past]);
    expect(page?.moreHref).toBe('/archive?date=2026-12-06&afterDate=2026-12-06&afterEdition=2');
    expect(m.current).not.toHaveBeenCalled(); expect(m.past).toHaveBeenCalledWith({ date: past }, { now: NOW, signal: expect.any(AbortSignal) });
    m.past.mockResolvedValue({ dates: [{ puzzleDate: past, editions: [
      { kind: 'legacy-primary', puzzleDate: past, puzzleId: null, puzzleNumber: 224, editionNumber: 1 },
    ] }], nextCursor: null });
    expect((await readOfficialDateLineupSelector(past, { now: NOW }))?.choices).toEqual([]);
  });
  it('keeps legacy practice links and hides unavailable ranked links on both dates', async () => {
    const available = 'daily-ed-v1-11111111-1111-4111-8111-111111111111';
    const editions = (date: string) => [
      { ...named(date), competitionMode: 'ranked' },
      { ...named(date), puzzleId: available, editionNumber: 3, competitionMode: 'legacy-practice' },
    ];
    m.current.mockResolvedValue({ puzzleDate: today, editions: editions(today), nextCursor: null });
    m.past.mockResolvedValue({ dates: [{ puzzleDate: past,
      editions: editions(past).map(edition => ({ ...edition, kind: 'official-secondary' })) }],
      nextCursor: null });
    const environment = { OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED: 'true' };
    expect((await readOfficialDateLineupSelector(today, { now: NOW, environment }))?.choices.map(x => x.puzzleId))
      .toEqual([null, available]);
    expect((await readOfficialDateLineupSelector(past, { now: NOW, environment }))?.choices.map(x => x.puzzleId))
      .toEqual([available]);
  });
  it('fails closed for cross-date metadata or provider failure without breaking the game', async () => {
    m.current.mockResolvedValue({ puzzleDate: past, editions: [], nextCursor: null });
    expect(await readOfficialDateLineupSelector(today, { now: NOW })).toBeNull();
    m.past.mockRejectedValue(new Error('private provider'));
    expect(await readOfficialDateLineupSelector(past, { now: NOW })).toBeNull();
  });
});

it('bounds and aborts optional metadata even when a provider never settles', async () => {
  vi.useFakeTimers();
  try {
    m.current.mockReturnValue(new Promise(() => {}));
    const pending = readOfficialDateLineupSelector(today, { now: NOW });
    const signal = m.current.mock.calls[0]?.[1].signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1200);
    expect(await pending).toBeNull();
    expect(signal.aborted).toBe(true);
  } finally { vi.useRealTimers(); }
});
