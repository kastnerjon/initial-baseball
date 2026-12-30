import { MissingPreparedDaily } from '../missingPreparedDaily';
import React from 'react';
import { DailyGameplayHeader, type DailyGameplayHeaderContent } from './DailyGameplayHeader';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocked = vi.hoisted(() => ({
  bootstrap: vi.fn(), authoritative: vi.fn(), replay: vi.fn(), connection: vi.fn(), chooser: vi.fn(), selector: vi.fn(), archive: vi.fn(), today: '2026-12-06',
}));
vi.mock('../serverDailyGapReplay', () => ({ latestDailyReplay: async () => mocked.replay()
  ? { date: '2026-12-05', path: '/archive/original/2026-12-05/daily-2026-12-05-editorial-ffffffff' } : null }));
vi.mock('../serverLineupOpenHint', () => ({ lineupOpenNeedsAccountVerification: async () => false }));
vi.mock('next/server', () => ({ connection: mocked.connection }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('not-found'); }, redirect: (path: string) => { throw new Error('redirect:' + path); } }));
vi.mock('../getPacificDailyDateString', () => ({ getPacificDailyDateString: () => mocked.today }));
vi.mock('../serverOfficialDailyEditionChoice', () => ({ isOfficialDailyEditionChooserVisible: mocked.chooser }));
vi.mock('../serverOfficialDateLineupSelector', () => ({ readOfficialDateLineupSelector: mocked.selector }));
vi.mock('../originalPrimaryReadAvailability', () => ({
  isAuthoritativeOriginalPrimaryReadEnabled: mocked.authoritative,
}));
vi.mock('../serverOfficialDailyArchiveSection', () => ({ isOriginalPrimaryArchiveReplayVisible: mocked.replay, isOfficialDailyArchiveVisible: mocked.archive }));
vi.mock('../serverCanonicalRuntime', () => ({
  dailyRuntime: { getBootstrap: mocked.bootstrap },
}));
vi.mock('../gameAvailability', () => ({
  isClassicInningEnabled: () => false,
}));
vi.mock('../serverCustomLineupV2GameplayHttp', () => ({
  isCustomLineupV2GameplayTransportEnabled: () => false,
}));
vi.mock('./DailyInningGame', () => ({
  DailyInningGame: ({ archivePath, header }: { archivePath?: string; header: DailyGameplayHeaderContent }) => <>
    <DailyGameplayHeader {...header} />
    <div id="primary-game" data-share-path={archivePath} />
  </>,
}));
vi.mock('./DailyHowToDialog', () => ({
  DailyHowToDialog: () => React.createElement('div'),
}));
vi.mock('./DailyModeNavigation', () => ({
  DailyModeNavigation: () => React.createElement('nav'),
}));
vi.mock('./DailyFooter', () => ({
  DailyFooter: () => React.createElement('footer'),
}));
import { DailyModePage } from './DailyModePage';

beforeEach(() => {
  vi.clearAllMocks();
  mocked.authoritative.mockReturnValue(false);
  mocked.replay.mockReturnValue(false);
  mocked.chooser.mockReturnValue(false);
  mocked.archive.mockReturnValue(false); mocked.today = '2026-12-06';
  mocked.selector.mockResolvedValue(null);
  mocked.connection.mockResolvedValue(undefined);
  mocked.bootstrap.mockImplementation(async (date, rulesetVersion) => ({
    puzzle: { id: 'legacy-primary', puzzleDate: date, puzzleNumber: 194 },
    rulesetVersion, progressionToken: 'signed-legacy', hintBundle: null,
  }));
});

describe('Daily mode edition navigation', () => {
  it('keeps the primary gameplay and hides unlaunched chooser navigation', async () => {
    const html = renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'points-v4' }));
    expect(html).toContain('primary-game');
    expect(html).toContain('<h1>Daily Nine</h1>');
    expect(html).toContain('<time dateTime="2026-12-06">12/6/2026</time>');
    expect(html).not.toContain('<footer');
    expect(html).not.toContain('daily-brand-lockup');
    expect(html).not.toContain('All today’s lineups');
    expect(mocked.connection).not.toHaveBeenCalled();
  });
  it('uses one non-clickable puzzle heading and no redundant lineup link', async () => {
    const html = renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'points-v4' }));
    expect(html).toContain('daily-masthead daily-masthead-compact');
    expect(html).toContain('<h1>Daily Nine</h1>');
    expect(html).toContain('<time dateTime="2026-12-06">12/6/2026</time>');
    expect(html).not.toContain('<footer');
    expect(html).not.toContain('href="/daily/editions"');
    expect(html).not.toContain('All today’s lineups');
    const classic = renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'classic-inning-v1' }));
    expect(classic).toContain('<h1>Classic Inning #194</h1>');
    expect(classic).toContain('primary-game');
    expect(classic).toContain('<footer');
    expect(mocked.connection).not.toHaveBeenCalled();
  });
  it('does not read optional selector metadata even with chooser enabled and preserves the game', async () => {
    mocked.chooser.mockReturnValue(true);
    mocked.selector.mockResolvedValue({ puzzleDate: '2026-12-06', choices: [{ kind: 'named',
      puzzleId: 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08', puzzleNumber: 224, title: 'Retro',
      href: '/daily/editions/daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08?date=2026-12-06' }], moreHref: null });
    const html = renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'points-v4' }));
    expect(html).not.toContain('Switch lineups for 2026-12-06');
    expect(html).not.toContain('Retro'); expect(html).toContain('primary-game');
    expect(mocked.connection).toHaveBeenCalledOnce();
    expect(mocked.selector).not.toHaveBeenCalled();
  });
  it('uses the permanent share only for a verified primary under the release gates', async () => {
    mocked.authoritative.mockReturnValue(true);
    mocked.replay.mockReturnValue(true);
    let marked = true;
    mocked.bootstrap.mockImplementation(async (date, rulesetVersion) => ({
      puzzle: { id: 'daily-' + date + '-editorial-12345678', puzzleDate: date, puzzleNumber: 194 },
      rulesetVersion, originalPrimarySealed: marked ? true : undefined, progressionToken: 'signed', hintBundle: null,
    }));
    expect(renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'points-v4' }))).toContain('data-share-path="/archive/original/');
    expect(renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'classic-inning-v1' }))).not.toContain('data-share-path=');
    mocked.replay.mockReturnValue(false);
    expect(renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'points-v4' }))).not.toContain('data-share-path=');
    mocked.replay.mockReturnValue(true); marked = false;
    expect(renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'points-v4' }))).not.toContain('data-share-path=');
  });
  it.each(['points-v4', 'classic-inning-v1'] as const)(
    'enters request-time rendering before each authoritative %s bootstrap', async rulesetVersion => {
      mocked.authoritative.mockReturnValue(true);
      for (let request = 0; request < 2; request++) {
        const html = renderToStaticMarkup(await DailyModePage({ rulesetVersion }));
        expect(html).toContain('primary-game');
      }
      expect(mocked.connection).toHaveBeenCalledTimes(2);
      expect(mocked.bootstrap).toHaveBeenCalledTimes(2);
      for (let request = 0; request < 2; request++) {
        expect(mocked.connection.mock.invocationCallOrder[request]!)
          .toBeLessThan(mocked.bootstrap.mock.invocationCallOrder[request]!);
      }
    },
  );
});

it('dated main renders today normally, and resolves an elapsed date only through its verified receipt', async () => {
  const date = '2026-12-06';
  expect(renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'points-v4', requestedDate: date }))).toContain('primary-game');
  mocked.today = '2026-12-07'; mocked.archive.mockReturnValue(true);
  const puzzleId = 'daily-2026-12-06-editorial-12345678';
  mocked.selector.mockResolvedValue({ puzzleDate: date, choices: [{ kind: 'main', puzzleId }] });
  await expect(DailyModePage({ rulesetVersion: 'points-v4', requestedDate: date })).rejects.toThrow('redirect:/archive/original/'+date+'/'+puzzleId);
  mocked.selector.mockResolvedValue(null);
  await expect(DailyModePage({ rulesetVersion: 'points-v4', requestedDate: date })).rejects.toThrow('redirect:/archive?date='+date);
  await expect(DailyModePage({ rulesetVersion: 'points-v4', requestedDate: '2026-12-08' })).rejects.toThrow('not-found');
});
it('does not render a different main if midnight crosses during bootstrap', async () => {
  mocked.archive.mockReturnValue(true);
  mocked.bootstrap.mockImplementationOnce(async () => {
    mocked.today = '2026-12-07';
    return { puzzle: { id: 'new-day', puzzleDate: mocked.today, puzzleNumber: 225 }, rulesetVersion: 'points-v4' };
  });
  await expect(DailyModePage({ rulesetVersion: 'points-v4', requestedDate: '2026-12-06' })).rejects.toThrow('redirect:/archive?date=2026-12-06');
});

it('offers Discover only for an explicitly missing current primary', async () => {
  mocked.authoritative.mockReturnValue(true);
  mocked.archive.mockReturnValue(true);
  mocked.replay.mockReturnValue(true);
  mocked.bootstrap.mockRejectedValueOnce(new MissingPreparedDaily(mocked.today));
  const html = renderToStaticMarkup(await DailyModePage({rulesetVersion:'points-v4'}));
  expect(html).toContain('Play Daily Nine from 2026-12-05');
  expect(html).not.toContain('primary-game');
  expect(html).toContain('Browse earlier lineups');
  expect(html).toContain('href="/archive"');
  mocked.bootstrap.mockRejectedValueOnce(new Error('database unavailable'));
  await expect(DailyModePage({rulesetVersion:'points-v4'})).rejects.toThrow('database unavailable');
});

it('remains retryable without archives and recovers on the next request', async () => {
  mocked.authoritative.mockReturnValue(true);
  mocked.bootstrap.mockRejectedValueOnce(new MissingPreparedDaily(mocked.today));
  const html = renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'points-v4' }));
  expect(html).toContain('Check again');
  expect(html).not.toContain('/archive');
  expect(renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'points-v4' }))).toContain('primary-game');
});
