import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocked = vi.hoisted(() => ({ community: vi.fn(), beta: vi.fn(), visible: vi.fn(), archive: vi.fn(), practice: vi.fn(), competitive: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('../serverCommunity', () => ({ isCommunityEnabled: mocked.community }));
vi.mock('../serverArchiveBetaRuntime', () => ({ listAvailableArchiveBetaPuzzles: mocked.beta }));
vi.mock('../serverOfficialDailyArchiveSection', () => ({ isOfficialDailyArchiveVisible: mocked.visible }));
vi.mock('../serverOfficialDailyEditionChoice', () => ({
  isOfficialDailyEditionPracticeVisible: mocked.practice, getOfficialDailyEditionPlayMode: () => mocked.competitive() ? 'ranked' : 'practice',
}));
vi.mock('../getPacificDailyDateString', () => ({ getPacificDailyDateString: () => '2026-12-07' }));
vi.mock('../serverUnifiedOfficialDailyArchiveSection', () => ({ readPrivateOfficialDiscover: mocked.archive }));
vi.mock('./serverDiscoverMetrics', () => ({ readDiscoverMetrics: vi.fn(async () => ({ byPuzzleId: {} })) }));
vi.mock('./ArchiveLocalResults', () => ({ ArchiveLocalResults: () => React.createElement('div', { 'data-testid': 'beta-results' }) }));
import ArchivePage from './page';
const ID = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
beforeEach(() => {
  vi.resetAllMocks();
  mocked.beta.mockResolvedValue([{ dailyNumber: 1, puzzleDate: '2026-10-20' }]);
  mocked.visible.mockReturnValue(true); mocked.practice.mockReturnValue(true); mocked.competitive.mockReturnValue(true);
  mocked.archive.mockResolvedValue({ dates: [
    { puzzleDate: '2026-12-07', editions: [{ kind: 'current-primary', puzzleId: null, puzzleDate: '2026-12-07',
      puzzleNumber: 225, editionNumber: 1, title: 'Daily Nine (All Eras)' }] },
    { puzzleDate: '2026-12-06', editions: [{ kind: 'official-secondary', puzzleId: ID, puzzleDate: '2026-12-06',
      puzzleNumber: 224, editionNumber: 2, title: 'Retro' }] },
  ], nextCursor: { puzzleDate: '2026-12-06', editionNumber: 2 } });
});
const render = async (query: Record<string,string|string[]|undefined> = {}) =>
  renderToStaticMarkup(await ArchivePage({ searchParams: Promise.resolve(query) }));
describe('Discover official library', () => {
  it('opens Community only when enabled and skips all official reads on that tab', async () => {
    mocked.community.mockReturnValue(true);
    const html = await render({ tab: 'community' });
    expect(html).toContain('href="/archive?tab=community" aria-current="page"');
    expect(html).not.toContain('Search by title or date');
    expect(mocked.archive).not.toHaveBeenCalled();
    expect(mocked.beta).not.toHaveBeenCalled();
    expect(await render()).toContain('href="/archive" aria-current="page"');
    mocked.community.mockReturnValue(false);
    expect(await render({ tab: 'community' })).not.toContain('Community');
  });
  it('keeps existing rollback fallback without privileged official reads', async () => {
    mocked.visible.mockReturnValue(false);
    expect(await render()).toContain('beta-results');
    expect(mocked.archive).not.toHaveBeenCalled();
  });
  it('lists today and past exact playable official lineups with global filter controls', async () => {
    const html = await render();
    expect(html).toContain('<h1>Discover</h1>');
    expect(html).toContain('Daily Nine (All Eras)');
    expect(html).toContain('Retro');
    expect(html.indexOf('Daily Nine (All Eras)')).toBeLessThan(html.indexOf('Retro'));
    expect(html).toContain('href="/daily/editions/' + ID + '?date=2026-12-06"');
    expect(html).toContain('name="search"'); expect(html).not.toContain('type="date"');
    expect(html).toContain('Search by title or date'); expect(html).toContain('Oldest');
    expect(html).toContain('>12/7</time>'); expect(html).toContain('>12/6</time>');
    expect(html).not.toContain('Discover includes playable official lineups from');
    expect(html).not.toContain('Archive beta'); expect(html).not.toContain('Daily #224');
    expect(mocked.beta).not.toHaveBeenCalled();
    expect(mocked.archive).toHaveBeenCalledWith({}, { now: expect.any(Date) });
  });
  it('preserves title/date/order on keyset continuation and resets only the cursor', async () => {
    const query = { q: 'Retro', date: '2026-12-06', sort: 'oldest', afterDate: '2026-12-06', afterEdition: '1' };
    const html = await render(query);
    expect(mocked.archive).toHaveBeenCalledWith(query, { now: expect.any(Date) });
    expect(html).toContain('/archive?sort=oldest&amp;q=Retro&amp;date=2026-12-06&amp;afterDate=2026-12-06&amp;afterEdition=2');
    expect(html).toContain('/archive?sort=oldest&amp;q=Retro&amp;date=2026-12-06');
    expect(html).toContain('Back to first page');
    expect(html).toContain('type="hidden" name="date" value="2026-12-06"');
  });
  it('retains the literal-title input name when an existing query looks like a date', async () => {
    const html = await render({ q: '12/6' });
    expect(html).toContain('name="q" value="12/6"');
  });
  it('rejects invalid repeated filters before privileged reader and never reflects secrets', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const html = await render({ q: ['PRIVATE', 'OTHER'] });
      expect(html).toContain('Invalid search');
      expect(html).toContain('href="/archive">Clear filters</a>');
      expect(html).not.toContain('PRIVATE');
      expect(mocked.archive).not.toHaveBeenCalled();
    } finally { log.mockRestore(); }
  });
  it('keeps the current main available on an unfiltered provider failure and redacts the fault', async () => {
    mocked.archive.mockRejectedValue(new Error('PRIVATE_PROVIDER_TOKEN'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const html = await render();
      expect(html).toContain('Daily Nine (All Eras)');
      expect(html).toContain('temporarily unavailable');
      expect(html).not.toContain('PRIVATE_');
      expect(log).toHaveBeenCalledWith('official-daily-archive-read-failed', { kind: 'unknown' });
      expect(await render({ q: 'Retro' })).not.toContain('Daily Nine (All Eras)');
    } finally { log.mockRestore(); }
  });
  it('shows a sanitized legacy rollback failure', async () => {
    mocked.visible.mockReturnValue(false);
    mocked.beta.mockRejectedValue(new Error('PRIVATE_BETA_TOKEN'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const html = await render();
      expect(html).toContain('The Archive beta is temporarily unavailable.');
      expect(html).not.toContain('PRIVATE_BETA_TOKEN');
    } finally { log.mockRestore(); }
  });
});
