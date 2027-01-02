// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountStats } from './AccountGameViews';
import { AccountGameResultsView, AccountResultsList } from './AccountGameResultsView';
import type { AccountGameResult, AccountGameResultsPage } from '../accountGameResultsContract';

vi.mock('./useGameCreators', () => ({
  useGameCreators: (ids: string[]) => ({names:Object.fromEntries(ids.map(id => [id, 'Casey'])),pending:false}),
}));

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
    const html = renderToStaticMarkup(<><AccountStats stats={page.stats} /><AccountResultsList page={page} /></>);
    expect(html).toContain('19.8');
    expect(html).toContain('points per 9 at-bats');
    expect(html).toContain('8/10');
    expect(html).not.toContain('Score percentage');
    expect(html).not.toContain('By decade');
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
    host.innerHTML = renderToStaticMarkup(<><AccountStats stats={stats} /><AccountResultsList page={{...page, stats,
      results: [{ ...result, rank: { place: 2, total: 15 } }]}} /></>);
    expect(host.querySelector('.decade-track span')?.getAttribute('style')).toContain('31.25%');
    expect(host.querySelector('.stats-explainer summary')?.textContent).toBe('How stats work');
    expect(host.textContent).toContain('83rd');
    expect(host.textContent).toContain('1 of 2 games');
    expect(host.textContent).toContain('13 of 17 at-bats');
    expect(host.textContent).toContain('#2 of 15 · 93rd Percentile');
    expect(host.querySelector('.games-score')?.textContent).toBe('Score 4 pts');
    expect(host.querySelector('.games-completed-row')?.textContent).toContain('by Casey');
    const rows = [...host.querySelectorAll('.account-era-table tbody tr')];
    expect(rows.map(row => [...row.children].map(cell => cell.textContent))).toEqual([
      ['1', '1990s', '8/10', '1.25'], ['—', '1980s', '3/3', '2.67'],
    ]);
  });
  it('keeps zero percentiles distinct from missing data and empty history', () => {
    for (const avgPercentile of [null, 0]) {
      const insights = { avgPercentile, comparedGames: avgPercentile === null ? 0 : 1, eras: [] };
      host.innerHTML = renderToStaticMarkup(<AccountStats stats={{...page.stats, insights}} />);
      expect(host.querySelectorAll('dd')[2]?.textContent).toBe(avgPercentile === null ? '—' : '0th');
      expect(host.textContent).not.toContain('By decade');
    }
    host.innerHTML = renderToStaticMarkup(<AccountStats stats={{ games: 0, atBats: 0, strikeouts: 0, points: 0, maximumPoints: 0 }} />);
    expect([...host.querySelectorAll('dd')].map(dd => dd.textContent)).toEqual(['0', '—', '—', '—']);
  });
  it('filters by creator, expands the whole score row, loads older pages once and waits for a manual retry on failure', async () => {
    const loadOlder = vi.fn(async () => {});
    const render = async (nextCursor: string | null, olderError = false, visible = true) => {
      await act(async () => root.render(<AccountResultsList visible={visible} page={{ ...page, nextCursor }}
        pagination={{ loadingOlder: false, olderError, loadOlder }} />));
    };
    await render('cursor-a');
    const summary = host.querySelector('summary')!;
    await act(async () => summary.click());
    expect(host.querySelector('details')?.open).toBe(true);
    expect(loadOlder).not.toHaveBeenCalled();
    const input = host.querySelector('input[type=search]')!;
    async function search(text: string) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    await search('casey');
    expect(host.querySelector('summary')?.textContent).toContain('Favorite Mets');
    expect(loadOlder).toHaveBeenCalledTimes(1);
    await render('cursor-a', true);
    await search('missing');
    expect(host.textContent).toContain('Partial results');
    expect(host.querySelector('summary')).toBeNull();
    await render('cursor-a');
    expect(loadOlder).toHaveBeenCalledTimes(1);
    await render('cursor-b', false, false);
    expect(loadOlder).toHaveBeenCalledTimes(1);
    await render('cursor-b');
    await render('cursor-b');
    expect(loadOlder).toHaveBeenCalledTimes(2);
    await render(null);
    expect(host.textContent?.match(/No matching games/g)).toHaveLength(1);
    await search('');
    expect(host.textContent).toContain('1 of 2 completed games');
  });
  it('reads server account only, clears private results when account changes, does not join account pages', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ accountId: owner })).mockResolvedValueOnce(Response.json(page));
    await act(async () => { root.render(<AccountGameResultsView accountOrigin={window.location.origin} />); });
    expect(host.textContent).toContain('Favorite Mets');
    expect(fetchMock.mock.calls[1]![1]?.headers).toEqual({ 'x-expected-account-id': owner });
    expect(host.textContent).toContain('Older results saved on this device');
    const [games, stats] = host.querySelectorAll<HTMLButtonElement>('.library-views button');
    const summary = host.querySelector<HTMLDetailsElement>('details.my-result')!;
    summary.open = true;
    expect(games?.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('.account-result-stats')).toBeNull();
    await act(async () => stats!.click());
    expect(stats?.getAttribute('aria-pressed')).toBe('true');
    expect(summary.closest('[hidden]')).not.toBeNull();
    expect(host.querySelector('.account-result-stats')?.textContent).toContain('19.8');
    await act(async () => games!.click());
    expect(summary.open).toBe(true);
    expect(summary.closest('[hidden]')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => stats!.click());
    fetchMock.mockResolvedValueOnce(Response.json({ accountId: other }))
      .mockResolvedValueOnce(Response.json({ results: [], nextCursor: null,
        stats: { games: 0, points: 0, maximumPoints: 0, atBats: 0, strikeouts: 0 } }));
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(host.textContent).not.toContain('Favorite Mets');
    expect(host.querySelector('.account-result-stats')).toBeNull();
    expect(host.querySelector('.library-views button')?.getAttribute('aria-pressed')).toBe('true');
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

it.each([true, false])('uses the exact signed Daily result with replay enabled=%s', async (replay) => {
  const date='2026-12-23',id='daily-'+date+'-editorial-abcdef12';
  const atBats=Array.from({length:9},(_,i)=>({pitchNumber:i+1,initials:'P'+(i+1),outcome:'HR' as const,
    hintsRevealed:0 as const,wrongGuesses:0,resolution:'correct' as const,score:4}));
  const exact: AccountGameResult={...result,resultKey:'primary_signed:primary-signed-'+attempt,lineupId:id,lineupTitle:'Daily Nine',
    lineupNumber:240,lineupDate:date,points:36,maximumPoints:36,lineupLength:9,atBats};
  const previous=window.location.pathname+window.location.search;
  window.history.replaceState(null,'','/results?dailyPuzzleId='+id+'&date='+date+'&puzzleNumber=240');
  try {
    fetchMock.mockResolvedValueOnce(Response.json({accountId:owner}))
      .mockResolvedValueOnce(Response.json({accountId:owner,saveScope:'a'.repeat(64),result:exact}));
    await act(async()=>{root.render(<AccountGameResultsView accountOrigin={window.location.origin} signedCutover={date} originalPrimaryReplayEnabled={replay}/>);});
    const path = '/archive/original/'+date+'/'+id;
    expect(host.querySelector('a[href^="/archive/original/"]')?.getAttribute('href')).toBe(replay ? path : undefined);
    expect(host.querySelectorAll('a[href="/results"]')).toHaveLength(1);
    expect(host.textContent).toContain('Back to My Games');
    const list = renderToStaticMarkup(<AccountResultsList page={{ ...page, results: [exact] }}
      originalPrimaryReplayEnabled={replay} />);
    expect(list.includes('href="'+path+'">Open scorecard')).toBe(replay);
    expect(host.textContent).toContain('Daily Nine #240');
    expect(host.textContent).toContain('36 / 36');
    expect(host.textContent).not.toContain('My Stats');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/account/game-context?lineupId='+id);
    fetchMock.mockResolvedValueOnce(Response.json({accountId:other}))
      .mockResolvedValueOnce(Response.json({accountId:owner,saveScope:'a'.repeat(64),result:exact}));
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(host.textContent).not.toContain('36 / 36');
    expect(host.querySelector('a[href^="/archive/original/"]')).toBeNull();
    expect(host.querySelectorAll('a[href="/results"]')).toHaveLength(1);
    expect(host.textContent).toContain('Your account changed');
  } finally {window.history.replaceState(null,'',previous);}
});

it('keeps one return path when an exact account result falls back to device history', async () => {
  const date='2026-12-23', id='daily-'+date+'-editorial-abcdef12';
  const previous=window.location.pathname+window.location.search;
  window.history.replaceState(null,'','/results?dailyPuzzleId='+id+'&date='+date+'&puzzleNumber=240');
  try {
    fetchMock.mockResolvedValueOnce(Response.json({accountId:owner}))
      .mockResolvedValueOnce(Response.json({accountId:owner,saveScope:'a'.repeat(64),result:null}));
    await act(async () => { root.render(<AccountGameResultsView accountOrigin={window.location.origin}
      signedCutover={date} originalPrimaryReplayEnabled />); });
    expect(host.textContent).toContain('No completed result is saved to your account');
    expect(host.querySelectorAll('a[href="/results"]')).toHaveLength(1);
    expect(host.querySelector('a[href^="/archive/original/"]')).toBeNull();
  } finally { window.history.replaceState(null,'',previous); }
});

async function searchCollection(value: string) {
  await act(async () => {
    const input = host.querySelector('input[type=search]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

it('restores filters, summary and Stats only after the same account returns, without persisting the search', async () => {
  const visit = (id: string) => fetchMock.mockResolvedValueOnce(Response.json({accountId:id})).mockResolvedValueOnce(Response.json(page));
  visit(owner);
  await act(async () => root.render(<AccountGameResultsView accountOrigin={location.origin}/>));
  await searchCollection('mets');
  const showStats = () => host.querySelectorAll<HTMLButtonElement>('.library-views button')[1]!;
  await act(async () => {
    host.querySelector('summary')!.click();
    const select = host.querySelector('select')!;
    select.value = 'custom';
    select.dispatchEvent(new Event('change', {bubbles:true}));
  });
  await act(async () => showStats().click());
  await act(async () => { window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})); });
  expect(host.querySelector('input, .my-result, .account-result-stats')).toBeNull();
  expect(location.href).not.toContain('mets');
  expect(JSON.stringify(history.state)).not.toContain('mets');
  visit(owner);
  await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})); });
  expect(showStats().getAttribute('aria-pressed')).toBe('true');
  await act(async () => host.querySelector<HTMLButtonElement>('.library-views button')!.click());
  expect(host.querySelector('input')?.value).toBe('mets');
  expect(host.querySelector('select')?.value).toBe('custom');
  expect(host.querySelector<HTMLDetailsElement>('.my-result')?.open).toBe(true);
  visit(other);
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  expect(host.querySelector('input')?.value).toBe('');
  expect(host.querySelector('select')?.value).toBe('all');
  expect(host.querySelector<HTMLDetailsElement>('.my-result')?.open).toBe(false);
});

it('combines exact named device games with signed history, without counting them or importing guest shortcuts', async () => {
  const { rememberCompletedEdition } = await import('../browserCompletedGameHistory');
  const { rememberGame } = await import('../gameLibrary');
  vi.useFakeTimers({toFake:['Date']});
  vi.setSystemTime(new Date('2027-01-04T12:00:00Z'));
  const day = '2027-01-04';
  const first = 'daily-ed-v1-' + attempt, second = 'daily-ed-v1-' + other;
  const primary = 'daily-' + day + '-editorial-abcdef12';
  const facts = Array.from({length:9}, (_,i)=>({...result.atBats[0]!,pitchNumber:i+1}));
  const signed = {...result, resultKey:'primary_signed:primary-signed-'+attempt,
    lineupId:primary, lineupNumber:252, lineupTitle:'Daily Nine', lineupDate:day,
    recordedAt:day+'T09:30:00Z',points:36,maximumPoints:36,lineupLength:9,atBats:facts};
  try {
    const hint = {title:'Modern',state:'active' as const, date:day, at:3, total:9};
    rememberGame(null,{...hint,id:first});
    rememberGame(null,{...hint,id:second,title:'Another game'});
    rememberGame(null,{...hint,id:result.lineupId,date:null,title:'Guest Custom'});
    rememberGame(null,{...hint,id:primary,title:'Guest primary'});
    rememberCompletedEdition(localStorage,'Modern',{puzzle:{id:first,puzzleNumber:252,puzzleDate:day},
      rulesetVersion:'points-v4',completedAtBats:facts});
    fetchMock.mockResolvedValueOnce(Response.json({accountId:owner}))
      .mockResolvedValueOnce(Response.json({...page,results:[signed]}))
      .mockResolvedValue(Response.json({}, {status:503}));
    await act(async()=>root.render(<AccountGameResultsView accountOrigin={location.origin} originalPrimaryReplayEnabled/>));
    const shelf=host.querySelector('.games-shelf')!;
    expect(shelf.textContent).toContain('Another game');
    expect(shelf.textContent).not.toMatch(/Modern|Guest Custom|Guest primary/);
    expect(shelf.querySelector('a')?.getAttribute('href')).toBe('/daily/editions/'+second+'?date='+day);
    expect(shelf.textContent).toContain('Jan 4');
    expect(host.querySelectorAll('.games-completed-row')).toHaveLength(2);
    await searchCollection('Modern');
    expect(host.querySelector('.games-completed-row')?.textContent).toContain('Modern');
    expect(host.querySelector('.my-result a')?.getAttribute('href')).toBe('/daily/editions/'+first+'?date='+day);
    await searchCollection('Daily Nine #252');
    expect(host.querySelector('.games-completed-row strong')?.textContent).toBe('All Eras');
    expect(host.querySelector('.my-result a')?.getAttribute('href')).toBe('/archive/original/'+day+'/'+primary);
    await searchCollection('Jan 4, 2027');
    expect(host.querySelectorAll('.games-completed-row')).toHaveLength(2);
    await act(async()=>host.querySelectorAll<HTMLButtonElement>('.library-views button')[1]!.click());
    expect(host.querySelector('dd')?.textContent).toBe(String(page.stats.games));
    expect(fetchMock.mock.calls.every(([,init])=>!init?.method||init.method==='GET')).toBe(true);
  } finally {localStorage.clear();vi.useRealTimers();}
});

it('discards a late private result and its filters after an intervening verified owner', async () => {
  const render = () => act(async()=>root.render(<AccountGameResultsView accountOrigin={location.origin}/>));
  const refresh = () => act(async()=>{window.dispatchEvent(new Event('focus'));});
  const session = (id:string) => fetchMock.mockResolvedValueOnce(Response.json({accountId:id}));
  session(owner).mockResolvedValueOnce(Response.json(page));
  await render();
  await searchCollection('Mets');
  let release!: (res:Response)=>void;
  session(owner).mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  await refresh();
  expect(host.querySelector('input')).toBeNull();
  session(other).mockResolvedValueOnce(Response.json({...page,results:[{...result,lineupTitle:'New collection'}]}));
  await refresh();
  await act(async()=>release(Response.json(page)));
  expect(host.textContent).not.toContain('Favorite Mets');
  expect(host.textContent).toContain('New collection');
  expect(host.querySelector('input')?.value).toBe('');
  session(owner).mockResolvedValueOnce(Response.json(page));
  await refresh();
  expect(host.querySelector('input')?.value).toBe('');
});

it('only requests comparisons for the current page of device editions, resetting the page on filter changes', async () => {
  const {newGameView}=await import('./gameViewMemory');
  const view=newGameView();
  const named=Array.from({length:21},(_,i)=>({
    key:'private-device-'+i,puzzleId:'daily-ed-v1-123e4567-e89b-42d3-a456-'+String(i).padStart(12,'0'),
    puzzleDate:'2027-01-04', puzzleNumber:252,mode:'Daily' as const,editionTitle:'Series '+i,
    rulesetVersion:'points-v4',submissionStatus:'submitted' as const,score:36,maximum:36,totalAtBats:9,atBats:[],
  }));
  fetchMock.mockImplementation(async()=>Response.json({},{status:503}));
  await act(async()=>root.render(<AccountResultsList visible={false} view={view} owner={owner} page={page} named={named}/>));
  expect(fetchMock).not.toHaveBeenCalled();
  await act(async()=>root.render(<AccountResultsList view={view} owner={owner} page={page} named={named}/>));
  expect(host.querySelectorAll('.games-completed-row')).toHaveLength(15);
  expect(fetchMock).toHaveBeenCalledTimes(15);
  await act(async()=>host.querySelectorAll<HTMLButtonElement>('nav button')[1]!.click());
  expect(host.textContent).toContain('16–22 of 22');
  expect(fetchMock).toHaveBeenCalledTimes(21);
  await searchCollection('Series');
  expect(host.textContent).toContain('1–15 of 21');
  expect(fetchMock).toHaveBeenCalledTimes(21);
  expect(host.innerHTML).not.toContain('private-device-');
});

it('restores a later mixed page and its open card with the fresh cursor of the same owner only', async () => {
  const { rememberCompletedEdition } = await import('../browserCompletedGameHistory');
  const day = '2026-12-21';
  const stats = { games: 100, points: 400, maximumPoints: 400, atBats: 100, strikeouts: 0 };
  const batch = (offset: number, nextCursor: string | null) => Response.json({stats, nextCursor,
    results: Array.from({length: 50}, (_, i) => {
      const n = offset + i + 1;
      const id = attempt.slice(0, -4) + String(n).padStart(4, '0');
      return {...result, resultKey:'custom_v2:' + id, lineupId:'custom-lineup-v2-' + id, lineupTitle:'Lineup ' + n};
    }),
  });
  const visit = (id: string, cursor: string) => fetchMock.mockResolvedValueOnce(Response.json({accountId:id}))
    .mockResolvedValueOnce(batch(0, cursor));
  const original = result.recordedAt + '|custom_v2|' + attempt;
  const fresh = result.recordedAt + '|custom_v2|' + other;
  const refresh = () => act(async () => { window.dispatchEvent(new Event('focus')); });
  try {
    rememberCompletedEdition(localStorage,'Modern',{puzzle:{id:'daily-ed-v1-'+attempt,puzzleNumber:238,puzzleDate:day},
      rulesetVersion:'points-v4',completedAtBats:Array.from({length:9},(_,i)=>({...result.atBats[0]!,pitchNumber:i+1}))});
    visit(owner, original);
    await act(async () => root.render(<AccountGameResultsView accountOrigin={location.origin}/>));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockResolvedValueOnce(batch(50, null));
    await act(async () => host.querySelector<HTMLButtonElement>('p.my-results-pagination button')!.click());
    for (let i=0;i<5;i++) await act(async () => host.querySelectorAll<HTMLButtonElement>('nav button')[1]!.click());
    expect(host.textContent).toContain('76–90 of 101');
    await act(async () => host.querySelector('summary')!.click());
    visit(owner, fresh).mockResolvedValueOnce(batch(50, null));
    await refresh();
    expect(host.textContent).toContain('76–90 of 101');
    expect(host.querySelector('details[open] strong')?.textContent).toBe('Lineup 76');
    expect(fetchMock.mock.calls[5]?.[0]).toBe('/api/account/results?cursor=' + encodeURIComponent(fresh));
    expect(fetchMock.mock.calls[5]?.[1]?.headers).toEqual({'x-expected-account-id':owner});
    for (let i=0;i<5;i++) await act(async () => host.querySelectorAll<HTMLButtonElement>('nav button')[0]!.click());
    visit(owner, original);
    await refresh();
    expect(host.textContent).toContain('1–15 of 51');
    expect(fetchMock).toHaveBeenCalledTimes(8);
    fetchMock.mockResolvedValueOnce(batch(50, null));
    await act(async () => host.querySelector<HTMLButtonElement>('p.my-results-pagination button')!.click());
    for (let i=0;i<5;i++) await act(async () => host.querySelectorAll<HTMLButtonElement>('nav button')[1]!.click());
    expect(host.querySelector('details[open] strong')?.textContent).toBe('Lineup 76');
    visit(other, original);
    await refresh();
    expect(host.textContent).toContain('1–15 of 51');
    expect(host.querySelector('details[open]')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(11);
  } finally { localStorage.clear(); }
});

it.each([15,10,9,0])('counts only the %i device games ahead of the account cutoff on page four', async newer => {
  const {newGameView}=await import('./gameViewMemory');
  const view={...newGameView(),page:3,accountDepth:100};
  const loadOlder=vi.fn(async()=>{});
  const results=Array.from({length:50},(_,i)=>({...result,resultKey:'custom_v2:'+i,lineupTitle:'Lineup '+(i+1)}));
  const named=Array.from({length:15},(_,i)=>({key:'local-'+i,puzzleId:'daily-ed-v1-'+attempt.slice(0,-2)+String(i).padStart(2,'0'),
    puzzleDate:i<newer?'2026-12-23':'2026-12-21',puzzleNumber:239,mode:'Daily' as const,editionTitle:'Edition '+i,
    rulesetVersion:'points-v4',submissionStatus:'submitted' as const,score:36,maximum:36,totalAtBats:9,atBats:[]}));
  await act(async()=>root.render(<AccountResultsList view={view} page={{...page,results,nextCursor:'older'}} named={named}
    pagination={{loadOlder,loadingOlder:false,olderError:false}}/>));
  expect(loadOlder).toHaveBeenCalledTimes(newer>=10?0:1);
  if(newer>=10){
    expect(host.textContent).toContain('46–60 of 65');
    expect(host.querySelector('summary strong')?.textContent).toBe('Lineup '+(46-newer));
  }else expect(host.textContent).toContain('Loading older games');
  expect(fetchMock).not.toHaveBeenCalled();
});

it('keeps Themed independent of account cursors and still restores unpaged account cards', async () => {
  const {newGameView}=await import('./gameViewMemory');
  const view=newGameView();
  view.type='themed';
  view.accountDepth=100;
  view.expanded.add('custom_v2:'+other);
  const loadOlder=vi.fn(async()=>{});
  const named=[{key:'local',puzzleId:'daily-ed-v1-'+other,puzzleDate:'2027-01-04',puzzleNumber:253,
    mode:'Daily' as const,editionTitle:'Modern',rulesetVersion:'points-v4',submissionStatus:'submitted' as const,
    score:36,maximum:36,totalAtBats:9,atBats:[]}];
  fetchMock.mockImplementation(async()=>Response.json({},{status:503}));
  const render=(olderError:boolean)=>act(async()=>root.render(<AccountResultsList view={view} page={{...page,nextCursor:'older'}}
    pagination={{loadOlder,loadingOlder:false,olderError}} named={named}/>));
  await render(false);
  expect(loadOlder).not.toHaveBeenCalled();
  expect(host.textContent).toContain('1 matching game');
  await render(true);
  expect(host.textContent).not.toMatch(/Partial results|Retry older|Older results are temporarily/);
  view.type='all';
  await act(async()=>root.render(<AccountResultsList key="unpaged" view={view} page={{...page,nextCursor:'fresh'}}
    pagination={{loadOlder,loadingOlder:false,olderError:false}}/>));
  expect(loadOlder).toHaveBeenCalledTimes(1);
});

it('scopes percentile sorting to account games and preserves visible device comparisons', async () => {
  const {newGameView} = await import('./gameViewMemory');
  const view = newGameView();
  const edition = {key:'local',puzzleId:'daily-ed-v1-'+other,puzzleDate:'2027-01-04',puzzleNumber:252,
    mode:'Daily' as const,editionTitle:'Modern',rulesetVersion:'points-v4',submissionStatus:'submitted' as const,
    score:36,maximum:36,totalAtBats:9,atBats:[]};
  const {puzzleId,puzzleDate,puzzleNumber,rulesetVersion} = edition;
  fetchMock.mockImplementation(async()=>Response.json({schemaVersion:1,kind:'completed',comparison:{
    puzzleId,puzzleDate,puzzleNumber,rulesetVersion,completedGameCount:1,averageTotalPoints:20,
    scoreHistogram:Array.from({length:73},(_,i)=>Number(i===40)),
  },freshness:{sourceReadAt:'2027-01-04T10:30:00Z',cacheStatus:'live'}}));
  const account = {...page,results:[{...result,rank:{place:2,total:2}}]};
  await act(async()=>root.render(<AccountResultsList page={account} named={[edition]} view={view}/>));
  const [filter,sort]=host.querySelectorAll('select');
  async function select(field:HTMLSelectElement,value:string) {
    await act(async()=>{field.value=value;field.dispatchEvent(new Event('change',{bubbles:true}));});
  }
  await select(sort!,'percentile');
  const rows=host.querySelectorAll('.games-completed-row');
  expect(rows[0]?.textContent).toContain('0th Percentile');
  expect(rows[1]?.textContent).toContain('100th percentile');
  expect(sort!.selectedOptions[0]?.textContent).toBe('Account percentile');
  expect(host.textContent).toContain('Games saved only on this device follow in date order.');
  await select(filter!,'themed');
  expect(sort!.querySelector('[value="percentile"]')).toBeNull();
  expect(sort!.value).toBe('newest');
  expect(view.sort).toBe('newest');
  expect(host.querySelectorAll('.games-completed-row')).toHaveLength(1);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
