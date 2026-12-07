import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocked = vi.hoisted(() => ({
  bootstrap: vi.fn(), authoritative: vi.fn(), replay: vi.fn(), connection: vi.fn(), chooser: vi.fn(), selector: vi.fn(),
}));
vi.mock('next/server', () => ({ connection: mocked.connection }));
vi.mock('../getPacificDailyDateString', () => ({ getPacificDailyDateString: () => '2026-12-06' }));
vi.mock('../serverOfficialDailyEditionChoice', () => ({ isOfficialDailyEditionChooserVisible: mocked.chooser }));
vi.mock('../serverOfficialDateLineupSelector', () => ({ readOfficialDateLineupSelector: mocked.selector }));
vi.mock('../originalPrimaryReadAvailability', () => ({
  isAuthoritativeOriginalPrimaryReadEnabled: mocked.authoritative,
}));
vi.mock('../serverOfficialDailyArchiveSection', () => ({ isOriginalPrimaryArchiveReplayVisible: mocked.replay }));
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
  DailyInningGame: ({ archivePath }: { archivePath?: string }) => React.createElement('div', { id: 'primary-game', 'data-share-path': archivePath }),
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
    expect(html).toContain('<h1><time dateTime="2026-12-06">12/6</time></h1>');
    expect(html).not.toContain('<footer');
    expect(html).not.toContain('daily-brand-lockup');
    expect(html).not.toContain('All today’s lineups');
    expect(mocked.connection).not.toHaveBeenCalled();
  });
  it('uses one non-clickable puzzle heading and no redundant lineup link', async () => {
    const html = renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'points-v4' }));
    expect(html).toContain('daily-masthead daily-masthead-compact');
    expect(html).toContain('<h1><time dateTime="2026-12-06">12/6</time></h1>');
    expect(html).not.toContain('<footer');
    expect(html).not.toContain('href="/daily/editions"');
    expect(html).not.toContain('All today’s lineups');
    const classic = renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'classic-inning-v1' }));
    expect(classic).toContain('<h1>Classic Inning #194</h1>');
    expect(classic).toContain('primary-game');
    expect(classic).toContain('<footer');
    expect(mocked.connection).not.toHaveBeenCalled();
  });
  it('reads bounded selector metadata only when enabled and preserves the game', async () => {
    mocked.chooser.mockReturnValue(true);
    mocked.selector.mockResolvedValue({ puzzleDate: '2026-12-06', choices: [{ kind: 'named',
      puzzleId: 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08', puzzleNumber: 224, title: 'Retro',
      href: '/daily/editions/daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08?date=2026-12-06' }], moreHref: null });
    const html = renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'points-v4' }));
    expect(html).toContain('Switch lineups for 2026-12-06');
    expect(html).toContain('Retro'); expect(html).toContain('primary-game');
    expect(mocked.connection).toHaveBeenCalledOnce();
    expect(mocked.selector).toHaveBeenCalledWith('2026-12-06');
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
