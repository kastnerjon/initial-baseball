// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountGameResultsView, AccountResultsList } from './AccountGameResultsView';
import type { AccountGameResult, AccountGameResultsPage } from '../accountGameResultsContract';

const owner = '123e4567-e89b-42d3-a456-426614174099';
const other = '123e4567-e89b-42d3-a456-426614174098';
const attempt = '123e4567-e89b-42d3-a456-426614174097';
const result: AccountGameResult = {
  resultKey: 'custom_v2:' + attempt, lineupId: 'custom-lineup-v2-' + attempt,
  lineupTitle: 'Favorite Mets', lineupNumber: null, lineupDate: null, rulesetVersion: 'points-v4',
  recordedAt: '2026-12-22T12:00:00+00:00', points: 4, maximumPoints: 4, lineupLength: 1,
  strikeouts: 0, strikeLimit: 3, populationAdmitted: true,
  atBats: [{ pitchNumber: 1, initials: 'AB', outcome: 'HR', hintsRevealed: 0,
    wrongGuesses: 0, resolution: 'correct', score: 4 }],
};
const page: AccountGameResultsPage = { results: [result], nextCursor: null,
  stats: { games: 2, points: 22, maximumPoints: 40, atBats: 10, strikeouts: 2 } };
const fetchMock = vi.fn<typeof fetch>();
let host: HTMLDivElement, root: Root;
(globalThis as Record<string, unknown>).React = React;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe('unified account Results and Stats', () => {
  it('shows lifetime weighted score across variable-length games, expandable scorecards, no credentials or identifiers', () => {
    const html = renderToStaticMarkup(<AccountResultsList page={page} />);
    expect(html).toContain('19.8');
    expect(html).toContain('points per 9 at-bats');
    expect(html).toContain('8/10');
    expect(html).not.toContain('Score percentage');
    expect(html).not.toContain('Performance by Era');
    expect(html).toContain('1 of 2 completed games');
    expect(html).toContain('Favorite Mets');
    expect(html).toContain('4 / 4');
    expect(html).toContain('AB</td>');
    expect(html).not.toContain(result.resultKey);
    expect(html).toContain('/custom/' + result.lineupId);
    expect(html).not.toContain(owner);
  });
  it('distinguishes ranked decades, small samples and unavailable comparisons', () => {
    const stats = { ...page.stats, atBats: 17, maximumPoints: 68, insights: {
      avgPercentile: 82.6, comparedGames: 1, eras: [
        { decade: '1990s', ab: 10, points: 12.5, guessed: 8 },
        { decade: '1980s', ab: 3, points: 8, guessed: 3 },
      ],
    } };
    host.innerHTML = renderToStaticMarkup(<AccountResultsList page={{...page, stats,
      results: [{ ...result, rank: { place: 2, total: 15 } }]}} />);
    expect(host.textContent).toContain('83rd');
    expect(host.textContent).toContain('1 of 2 games');
    expect(host.textContent).toContain('13 of 17 at-bats');
    expect(host.textContent).toContain('#2 of 15');
    const rows = [...host.querySelectorAll('.account-era-table tbody tr')];
    expect(rows.map(row => [...row.children].map(cell => cell.textContent))).toEqual([
      ['1', '1990s', '8/10', '1.25'], ['—', '1980s', '3/3', '2.67'],
    ]);
  });
  it('keeps zero percentiles distinct from missing data and empty history', () => {
    for (const avgPercentile of [null, 0]) {
      const insights = { avgPercentile, comparedGames: avgPercentile === null ? 0 : 1, eras: [] };
      host.innerHTML = renderToStaticMarkup(<AccountResultsList page={{...page, stats:{...page.stats, insights}}} />);
      expect(host.querySelectorAll('dd')[2]?.textContent).toBe(avgPercentile === null ? '—' : '0th');
      expect(host.textContent).not.toContain('Performance by Era');
    }
    host.innerHTML = renderToStaticMarkup(<AccountResultsList page={{ results: [], nextCursor: null,
      stats: { games: 0, atBats: 0, strikeouts: 0, points: 0, maximumPoints: 0 } }} />);
    expect([...host.querySelectorAll('dd')].map(dd => dd.textContent)).toEqual(['0', '—', '—', '—']);
  });
  it('reads server account only, clears private results when account changes, does not join account pages', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ accountId: owner })).mockResolvedValueOnce(Response.json(page));
    await act(async () => { root.render(<AccountGameResultsView accountOrigin={window.location.origin} />); });
    expect(host.textContent).toContain('Favorite Mets');
    expect(fetchMock.mock.calls[1]![1]?.headers).toEqual({ 'x-expected-account-id': owner });
    expect(host.textContent).toContain('Older results saved on this device');
    fetchMock.mockResolvedValueOnce(Response.json({ accountId: other }))
      .mockResolvedValueOnce(Response.json({ results: [], nextCursor: null,
        stats: { games: 0, points: 0, maximumPoints: 0, atBats: 0, strikeouts: 0 } }));
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(host.textContent).not.toContain('Favorite Mets');
    expect(host.textContent).toContain('No completed games saved to your account');
    expect(fetchMock.mock.calls[3]![1]?.headers).toEqual({ 'x-expected-account-id': other });
  });
  it('does not show private history on foreign origin or when an account verification fails', async () => {
    await act(async () => { root.render(<AccountGameResultsView accountOrigin="https://foreign.example" />); });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Saved on this device');
    fetchMock.mockResolvedValueOnce(Response.json({ accountId: owner }))
      .mockResolvedValueOnce(Response.json({ error: 'account_changed' }, { status: 409 }));
    await act(async () => { root.render(<AccountGameResultsView accountOrigin={window.location.origin} />); });
    expect(host.textContent).toContain('Your account changed');
    expect(host.textContent).not.toContain('Favorite Mets');
  });
});

it('opens an exact signed Daily result rather than the first page of account history',async()=>{
  const date='2026-12-23',id='daily-'+date+'-editorial-abcdef12';
  const atBats=Array.from({length:9},(_,i)=>({pitchNumber:i+1,initials:'P'+(i+1),outcome:'HR' as const,
    hintsRevealed:0 as const,wrongGuesses:0,resolution:'correct' as const,score:4}));
  const exact={...result,resultKey:'primary_signed:primary-signed-'+attempt,lineupId:id,lineupTitle:'Daily Nine',
    lineupNumber:240,lineupDate:date,points:36,maximumPoints:36,lineupLength:9,atBats};
  const previous=window.location.pathname+window.location.search;
  window.history.replaceState(null,'','/results?dailyPuzzleId='+id+'&date='+date+'&puzzleNumber=240');
  try {
    fetchMock.mockResolvedValueOnce(Response.json({accountId:owner}))
      .mockResolvedValueOnce(Response.json({accountId:owner,saveScope:'a'.repeat(64),result:exact}));
    await act(async()=>{root.render(<AccountGameResultsView accountOrigin={window.location.origin} signedCutover={date}/>);});
    expect(host.textContent).toContain('Daily Nine #240');
    expect(host.textContent).toContain('36 / 36');
    expect(host.textContent).not.toContain('My Stats');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/account/game-context?lineupId='+id);
    fetchMock.mockResolvedValueOnce(Response.json({accountId:other}))
      .mockResolvedValueOnce(Response.json({accountId:owner,saveScope:'a'.repeat(64),result:exact}));
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(host.textContent).not.toContain('36 / 36');
    expect(host.textContent).toContain('Your account changed');
  } finally {window.history.replaceState(null,'',previous);}
});
