// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AllLineups, mergeLineups } from './AllLineups';
import type { OfficialDiscoverRow } from './OfficialDiscoverRows';
import { discoverPath } from '../officialDiscoverQuery';

const date = '2026-12-20';
const key = '123e4567-e89b-42d3-a456-426614174081';
const custom = { title: 'Lefties', creator: 'José', creatorKey: key, puzzleId: 'custom-lineup-v2-' + key,
  plays: 2, weekPlays: 1, average: 9, atBats: 3, publishedAt: date + 'T00:00:00Z' };
const official = (n: number, day = date): OfficialDiscoverRow => ({
  date: day, title: 'Official ' + n, href: '/daily/editions/' + n + '?date=' + day, status: 'Scored play',
  identity: { puzzleDate: day, puzzleNumber: 238, puzzleId: 'daily-ed-v1-' + n },
});
const base = { rows: [official(1)], filter: { order: 'newest' as const }, afterDate: null, throughDate: null };

it.each(['oldest', 'newest'] as const)('partitions the full Community snapshot at a split Official day in %s order', order => {
  const community = ['21','20','20','19'].map((day,i) => ({ ...custom, puzzleId: 'c' + i,
    publishedAt: '2026-12-' + day + 'T07:59:59.999Z' }));
  const pages = [
    { rows: Array.from({length:30}, (_,i)=>official(i)), afterDate: null, throughDate: date },
    { rows: [official(30)], afterDate: date, throughDate: date },
    { rows: [official(31)], afterDate: date, throughDate: null },
  ].map(page => mergeLineups({ ...page, filter: { order } }, community));
  const all = pages.flat();
  expect(all).toHaveLength(36);
  const sorted = all.map(item => item.date).sort();
  expect(all.map(item => item.date)).toEqual(order === 'oldest' ? sorted : sorted.reverse());
  const ids = (rows: typeof all) => rows.flatMap(item => 'community' in item ? [item.community.puzzleId] : []);
  expect(ids(pages[0]!)).toEqual([order === 'newest' ? 'c0' : 'c3', 'c1', 'c2']);
  expect(ids(pages[1]!)).toEqual([]);
  expect(ids(pages[2]!)).toEqual([order === 'newest' ? 'c3' : 'c0']);
  expect(all.at(33)).toMatchObject({official: {title:'Official 30'}});
});

it('keeps the All source, escaped search, day and edition in the continuation', () => {
  expect(discoverPath({order:'oldest',title:'A & B',date},{puzzleDate:date,editionNumber:3},true))
    .toBe('/archive?tab=all&sort=oldest&q=A+%26+B&date=2026-12-20&afterDate=2026-12-20&afterEdition=3');
});

const historyRead = vi.hoisted(() => vi.fn());
vi.mock('../browserCompletedGameHistory', () => ({ readBrowserCompletedGameHistory: historyRead }));
const request = vi.fn();
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
beforeEach(() => {
  historyRead.mockReset().mockReturnValue({status:'ready', games:[], unreadableRecords:0});
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  vi.stubGlobal('fetch', request.mockReset().mockImplementation(async () => Response.json({asOf:custom.publishedAt,items:[custom]})));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const show = (title = '', day?: string) => act(async () => {
  root.render(<React.StrictMode><AllLineups {...base} metrics={{'daily-ed-v1-1':{average:13,plays:3}}}
    filter={{order:'newest',title,...(day ? {date:day} : {})}} /></React.StrictMode>);
});

it('shares one directory across title, creator and date filters, with separate report and byline links', async () => {
  await show();
  expect([...host.querySelectorAll('li strong')].map(el=>el.textContent)).toEqual(['Lefties','Official 1']);
  expect(host.querySelector('a.lineup-primary')?.getAttribute('href')).toBe('/custom/' + custom.puzzleId);
  expect(host.querySelector('a.lineup-creator')?.getAttribute('href')).toBe('/archive?tab=community&creator=' + key);
  expect(host.querySelector('a.lineup-row')?.getAttribute('href')).toBe(official(1).href);
  expect(host.querySelectorAll('li > button[aria-label="Report Lefties"]')).toHaveLength(1);
  expect(host.textContent).toContain('Official · Dec 20 · Medium · 3 plays');
  expect(host.textContent).toContain('Community · Dec 20 · Easy · 2 plays');
  // q=12/20 is a literal title or byline. Only a parsed date matches publication day.
  await show('12/20');
  expect(host.textContent).not.toContain('Lefties');
  await show('',date);
  expect(host.textContent).toContain('Lefties');
  await show('jose', date);
  expect(host.textContent).toContain('Lefties');
  await show('LEFT', '2026-12-21');
  expect(host.textContent).not.toContain('Lefties');
  await show('xyz');
  expect(host.textContent).not.toContain('Lefties');
  expect(request.mock.calls.map(call=>call[0])).toEqual(['/api/community?view=creators']);
});

it('keeps zero and missing totals separate for different editions on one day', async () => {
  await act(async () => root.render(<AllLineups {...base} rows={[official(1), official(2)]}
    metrics={{ 'daily-ed-v1-1': { average: null, plays: 0 } }} />));
  const links = host.querySelectorAll('a.lineup-row');
  expect(links[0]?.textContent).toContain('Unrated · 0 plays');
  expect(links[1]?.textContent).toContain('Stats unavailable');
  expect(links[1]?.textContent).not.toContain('0 plays');
});

it.each(['pageshow', 'popstate'])('drops withdrawn lineups on %s restoration', async event => {
  await show();
  expect(host.textContent).toContain('Lefties');
  request.mockResolvedValueOnce(Response.json({asOf:custom.publishedAt,items:[]}));
  await act(async () => { window.dispatchEvent(event === 'pageshow' ? new PageTransitionEvent(event, {persisted:true}) : new PopStateEvent(event)); });
  expect(host.textContent).not.toContain('Lefties');
  expect(host.textContent).toContain('Official 1');
  expect(request).toHaveBeenCalledTimes(2);
});

it('keeps Official usable and reports an incomplete directory separately', async () => {
  request.mockResolvedValueOnce(new Response('sensitive', {status:503}));
  await show();
  expect(host.textContent).toContain('Community lineups are unavailable');
  expect(host.textContent).toContain('Official 1');
  expect(host.textContent).not.toMatch(/sensitive|No matching/);
});

it('keeps Official links available throughout a stalled directory read and ignores an obsolete reply', async () => {
  let finish!: (value: Response) => void;
  request.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }));
  await show();
  expect(host.textContent).toContain('Loading Community');
  expect(host.textContent).not.toMatch(/unavailable|No matching/);
  expect(host.querySelector('a.lineup-row')?.getAttribute('href')).toBe(official(1).href);
  request.mockResolvedValueOnce(Response.json({asOf:custom.publishedAt,items:[]}));
  await act(async () => { window.dispatchEvent(new PopStateEvent('popstate')); });
  await act(async () => { finish(Response.json({asOf:custom.publishedAt,items:[custom]})); });
  expect(host.textContent).not.toMatch(/Loading|Lefties/);
  expect(host.textContent).toContain('Official 1');
  expect(request).toHaveBeenCalledTimes(2);
});

it('uses the same exact local scorecard as Official without fetching a percentile or exposing a score', async () => {
  const game = { ...official(1).identity, mode:'Daily', rulesetVersion:'points-v4', score:31, submissionStatus:'submitted' };
  historyRead.mockReturnValue({status:'ready', games:[game], unreadableRecords:0});
  await show();
  const link = () => host.querySelector('a.lineup-row')!;
  expect(link().getAttribute('href')).toBe('/results?dailyPuzzleId=daily-ed-v1-1&date=2026-12-20&puzzleNumber=238');
  expect(link().textContent).toContain('Results');
  expect(link().textContent).not.toContain('31');
  for (const mismatch of [{puzzleNumber:237}, {puzzleDate:'2026-12-19'}, {puzzleId:'other'}, {rulesetVersion:'old'}]) {
    historyRead.mockReturnValue({status:'ready', games:[{...game,...mismatch}], unreadableRecords:0});
    await act(async () => { window.dispatchEvent(new StorageEvent('storage')); });
    expect(link().getAttribute('href')).toBe(official(1).href);
    expect(link().textContent).toContain('Play');
  }
  expect(request).toHaveBeenCalledTimes(1);
});
