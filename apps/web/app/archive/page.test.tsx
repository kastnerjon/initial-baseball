import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocked = vi.hoisted(() => ({ beta: vi.fn(), visible: vi.fn(), archive: vi.fn(), practice: vi.fn(), competitive: vi.fn(), chooser: vi.fn(), current: vi.fn() }));
vi.mock('../serverArchiveBetaRuntime', () => ({ listAvailableArchiveBetaPuzzles: mocked.beta }));
vi.mock('../serverOfficialDailyArchiveSection', () => ({ isOfficialDailyArchiveVisible: mocked.visible }));
vi.mock('../serverOfficialDailyEditionChoice', () => ({
  isOfficialDailyEditionPracticeVisible: mocked.practice, isOfficialDailyEditionCompetitiveVisible: mocked.competitive,
  isOfficialDailyEditionChooserVisible: mocked.chooser, readCurrentOfficialDailyEditionChoice: mocked.current,
}));
vi.mock('../getPacificDailyDateString', () => ({ getPacificDailyDateString: () => '2026-11-06' }));
vi.mock('../serverUnifiedOfficialDailyArchiveSection', () => ({ readPrivateUnifiedOfficialDailyArchive: mocked.archive }));
vi.mock('./ArchiveLocalResults', () => ({ ArchiveLocalResults: () => React.createElement('div', { 'data-testid': 'beta-results' }) }));
import ArchivePage from './page';
const ID = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
beforeEach(() => {
  vi.clearAllMocks();
  mocked.beta.mockResolvedValue([{ dailyNumber: 1, puzzleDate: '2026-10-20' }]);
  mocked.visible.mockReturnValue(true); mocked.practice.mockReturnValue(true); mocked.competitive.mockReturnValue(true);
  mocked.chooser.mockReturnValue(true);
  mocked.archive.mockResolvedValue({ dates: [{ puzzleDate: '2026-11-05', editions: [
    { kind: 'legacy-primary', puzzleId: null, puzzleDate: '2026-11-05', puzzleNumber: 193, editionNumber: 1, title: 'Puzzle 1' },
    { kind: 'official-secondary', puzzleId: ID, puzzleDate: '2026-11-05', puzzleNumber: 193, editionNumber: 2, title: 'Retro' },
  ] }], nextCursor: null });
  mocked.current.mockResolvedValue({ puzzleDate: '2026-11-06', editions: [], nextCursor: null });
});
const render = async (query: Record<string,string|string[]|undefined> = {}) =>
  renderToStaticMarkup(await ArchivePage({ searchParams: Promise.resolve(query) }));
describe('Discover official library', () => {
  it('keeps the existing rollback fallback when official browsing is disabled', async () => {
    mocked.visible.mockReturnValue(false);
    const html = await render();
    expect(html).toContain('beta-results');
    expect(mocked.archive).not.toHaveBeenCalled();
    expect(mocked.current).not.toHaveBeenCalled();
  });
  it('shows today and past playable official editions in one list, without the beta reader or unavailable rows', async () => {
    const html = await render();
    expect(html).toContain('<h1>Discover</h1>');
    expect(html).toContain('Main lineup');
    expect(html).toContain('Retro');
    expect(html.indexOf('Main lineup')).toBeLessThan(html.indexOf('Retro'));
    expect(html).toContain('href="/daily/editions/' + ID + '?date=2026-11-05"');
    expect(html).not.toContain('Archive beta');
    expect(html).not.toContain('Daily #193');
    expect(html).not.toContain('beta-results');
    expect(mocked.beta).not.toHaveBeenCalled();
    expect(mocked.archive).toHaveBeenCalledWith({}, { now: expect.any(Date) });
    expect(mocked.current).toHaveBeenCalledWith({}, { now: expect.any(Date) });
    expect(mocked.archive.mock.calls[0]![1].now).toBe(mocked.current.mock.calls[0]![1].now);
  });
  it('retains cursor validation and never repeats today on older pages', async () => {
    const html = await render({ afterDate: '2026-11-05', afterEdition: '2', utm_source: 'newsletter' });
    expect(mocked.archive).toHaveBeenCalledWith({ afterDate: '2026-11-05', afterEdition: '2' }, { now: expect.any(Date) });
    expect(mocked.current).not.toHaveBeenCalled();
    expect(html).not.toContain('Main lineup');
    expect(html).toContain('Back to newest lineups');
    await render({ afterDate: '2026-11-05' });
    expect(mocked.archive).toHaveBeenLastCalledWith({ afterDate: '2026-11-05' }, { now: expect.any(Date) });
  });
  it('keeps primary available when independent readers fail and sanitizes errors', async () => {
    mocked.archive.mockRejectedValue(new Error('PRIVATE_PROVIDER_TOKEN'));
    mocked.current.mockRejectedValue(new Error('PRIVATE_CURRENT_TOKEN'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const html = await render();
      expect(html).toContain('Main lineup');
      expect(html).toContain('The older official lineup list is temporarily unavailable.');
      expect(html).toContain('More of today’s lineups are temporarily unavailable.');
      expect(html).not.toContain('PRIVATE_');
      expect(log).toHaveBeenCalledWith('official-daily-archive-read-failed', { kind: 'unknown' });
      expect(JSON.stringify(log.mock.calls)).not.toContain('PRIVATE_');
      expect(mocked.beta).not.toHaveBeenCalled();
    } finally { log.mockRestore(); }
  });
  it('does not read current editions when the chooser gate is off', async () => {
    mocked.chooser.mockReturnValue(false);
    expect(await render()).toContain('Main lineup');
    expect(mocked.current).not.toHaveBeenCalled();
  });
  it('shows a sanitized rollback failure', async () => {
    mocked.visible.mockReturnValue(false);
    mocked.beta.mockRejectedValue(new Error('PRIVATE_BETA_TOKEN'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const html = await render();
      expect(html).toContain('The Archive beta is temporarily unavailable.');
      expect(html).not.toContain('PRIVATE_');
      expect(log).toHaveBeenCalledWith('archive-beta-read-failed');
    } finally { log.mockRestore(); }
  });
});
