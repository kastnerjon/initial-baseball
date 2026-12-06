import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocked = vi.hoisted(() => ({
  bootstrap: vi.fn(), enabled: vi.fn(), authoritative: vi.fn(), replay: vi.fn(), connection: vi.fn(),
}));
vi.mock('next/server', () => ({ connection: mocked.connection }));
vi.mock('../originalPrimaryReadAvailability', () => ({
  isAuthoritativeOriginalPrimaryReadEnabled: mocked.authoritative,
}));
vi.mock('../serverOfficialDailyEditionChoice', () => ({
  isOfficialDailyEditionChooserVisible: mocked.enabled,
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
  mocked.enabled.mockReturnValue(false);
  mocked.authoritative.mockReturnValue(false);
  mocked.replay.mockReturnValue(false);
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
    expect(html).toContain('Daily Nine');
    expect(html).not.toContain('Choose another official Daily puzzle');
    expect(mocked.connection).not.toHaveBeenCalled();
  });
  it('shows the chooser link only in Daily Nine under the explicit gate', async () => {
    mocked.enabled.mockReturnValue(true);
    const html = renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'points-v4' }));
    expect(html).toContain('primary-game');
    expect(html).toContain('href="/daily/editions"');
    expect(html).toContain('Choose another official Daily puzzle');
    const classic = renderToStaticMarkup(await DailyModePage({ rulesetVersion: 'classic-inning-v1' }));
    expect(classic).toContain('primary-game');
    expect(classic).not.toContain('Choose another official Daily puzzle');
    expect(mocked.connection).not.toHaveBeenCalled();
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
