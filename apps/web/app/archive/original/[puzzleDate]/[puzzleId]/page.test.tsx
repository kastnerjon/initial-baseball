import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ bootstrap: vi.fn(), selector: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND'); } }));
vi.mock('../../../../serverOriginalPrimaryReplay', () => ({ loadOriginalPrimaryReplayBootstrap: mock.bootstrap }));
vi.mock('../../../../serverOfficialDateLineupSelector', () => ({ readOfficialDateLineupSelector: mock.selector }));
vi.mock('../../../../getPacificDailyDateString', () => ({ getPacificDailyDateString: () => '2026-12-16' }));
vi.mock('../../../../components/DailyInningGame', () => ({ DailyInningGame: ({ header }: { header: { identity: React.ReactNode } }) => <>{header.identity}</> }));
vi.mock('../../../../components/OriginalPrimaryReplayHistoryMarker', () => ({ OriginalPrimaryReplayHistoryMarker: () => null }));
vi.mock('../../../../components/DailyHowToDialog', () => ({ DailyHowToDialog: () => null }));
vi.mock('../../../../components/FeaturedLineupNavigation', () => ({ FeaturedLineupIdentity: () => null }));

import OriginalPrimaryReplayPage from './page';

const date = '2026-12-15';
const id = 'daily-' + date + '-editorial-12345678';
const input = (puzzleDate = date, puzzleId = id) => ({ params: Promise.resolve({ puzzleDate, puzzleId }) });
const admitted = (puzzleDate = date, puzzleId = id) => ({
  puzzle: { id: puzzleId, puzzleDate }, rulesetVersion: 'points-v4',
});

beforeEach(() => {
  vi.resetAllMocks();
  mock.bootstrap.mockResolvedValue(admitted());
  mock.selector.mockResolvedValue(null);
});

describe('exact original replay operator admission', () => {
  it('marks the already admitted past page, not a failed or mismatched decode', async () => {
    const html = renderToStaticMarkup(await OriginalPrimaryReplayPage(input()));
    expect(mock.bootstrap).toHaveBeenCalledWith(date, id);
    expect(mock.selector).not.toHaveBeenCalled();
    expect(html).toContain('<h1>Daily Nine (All Eras)</h1>');
    expect(html).toContain('<time dateTime="2026-12-15">12/15</time>');
    expect(html).not.toContain('Switch lineups for');
    expect(html).toContain('data-featured-admission="original-primary" data-featured-puzzle-id="' + id + '" data-featured-puzzle-date="' + date + '" data-featured-play-mode="original"');
    mock.bootstrap.mockResolvedValueOnce(null);
    await expect(OriginalPrimaryReplayPage(input())).rejects.toThrow('NOT_FOUND');
    mock.bootstrap.mockResolvedValueOnce(admitted(date, 'different'));
    expect(renderToStaticMarkup(await OriginalPrimaryReplayPage(input()))).not.toContain('data-featured-admission');
  });
  it('does not mark today even if the exact replay page is playable', async () => {
    const today = '2026-12-16';
    const todayId = 'daily-' + today + '-editorial-12345678';
    mock.bootstrap.mockResolvedValueOnce(admitted(today, todayId));
    expect(renderToStaticMarkup(await OriginalPrimaryReplayPage(input(today, todayId)))).not.toContain('data-featured-admission');
  });
});
