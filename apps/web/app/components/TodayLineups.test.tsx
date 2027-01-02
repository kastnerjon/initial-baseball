// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DiscoverResults } from '../archive/DiscoverResults';
import { rememberCompletedEdition } from '../browserCompletedGameHistory';
import { rememberGame } from '../gameLibrary';
import { deliverSignedGameCompletion } from '../signedGameCompletionOutbox';
import { MoreToday, TodayLinks, TodayProvider } from './TodayLineups';

const date = '2027-01-04', accountId = '123e4567-e89b-42d3-a456-426614174099';
const main = { puzzleDate: date, puzzleNumber: 253, puzzleId: 'daily-' + date + '-editorial-aaccccbb' };
const primary = { ...main, title: 'All Eras', kind: 'primary', difficulty: 'Medium' };
const named = { ...primary, title: 'Modern', puzzleId: 'daily-ed-v1-' + accountId, kind: 'ranked' };
const feed = vi.fn(), account = vi.fn();
const badge = () => document.querySelector('.today-trigger span')?.textContent;
const click = (selector: string) => act(async () => { document.querySelector<HTMLButtonElement>(selector)!.click(); });
const event = (type: string) => act(async () => { window.dispatchEvent(new Event(type)); });
let root: ReturnType<typeof createRoot>;
const render = (footer = false) => act(async () => root.render(<TodayProvider origin={location.origin} cutoff={date}>
  <TodayLinks active />{footer && <MoreToday puzzleId={main.puzzleId} day={date} owner={accountId} />}
</TodayProvider>));
beforeEach(() => {
  vi.useFakeTimers().setSystemTime(new Date(date + 'T12:00:00Z'));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
  feed.mockReset().mockImplementation(async () => Response.json({ date, rows: [primary, named] }));
  account.mockReset().mockImplementation(async () => Response.json({ accountId, daily: [], custom: [], active: [] }));
  vi.stubGlobal('fetch', (path: string) => path === '/api/daily/today' ? feed() : account());
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; localStorage.clear(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('uses the exact scorecard, keeps Resume unfinished and hides zero', async () => {
  await render();
  expect(badge()).toBe('2');
  await render(true);
  expect(badge()).toBe('1');
  await click('.today-more');
  expect(document.querySelector('.today-panel a')?.textContent).toContain('Results');
  expect(document.querySelector('.today-panel a')?.getAttribute('href')).toBe('/daily/main/' + date);
  const game = { id: named.puzzleId, title: 'Modern', at: 4, total: 9, date };
  for (const state of ['active','complete']) {
    localStorage.setItem('ib:my-games:v1:guest', JSON.stringify([{ ...game, state }]));
    await event('ib:my-games-changed');
    expect(badge()).toBe(state === 'active' ? '1' : undefined);
    expect(document.querySelector('.today-panel a:last-child')?.textContent).toContain(state === 'active' ? 'Resume' : 'Results');
  }
  expect(document.querySelector('.today-more')).toBeNull();
  expect(feed).toHaveBeenCalledTimes(1);
});
it('clears the old owner and suppresses an unverifiable count, then retries', async () => {
  account.mockResolvedValueOnce(Response.json({ accountId, daily: [main], custom: [], active: [] }));
  await render(true);
  await event('blur');
  expect(badge()).toBeUndefined();
  account.mockResolvedValueOnce(Response.json({}, { status: 503 }));
  await event('focus');
  await click('.today-trigger');
  expect(document.body.textContent).toContain('Couldn’t verify');
  account.mockResolvedValueOnce(Response.json({ accountId: accountId.slice(0,-1) + '7', daily: [], custom: [], active: [] }));
  await click('.today-panel p button');
  expect(badge()).toBe('2');
  expect(document.querySelector('.today-more')).toBeNull();
});
it('retires the action at Pacific midnight without accepting yesterday’s response', async () => {
  vi.setSystemTime(new Date('2027-01-05T07:59:59Z'));
  await render(true);
  expect(document.querySelector('.today-more')).toBeTruthy();
  await click('.today-more');
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(document.querySelector('.today-more')).toBeNull();
  expect(document.body.textContent).toContain('Couldn’t load');
  expect(document.body.textContent).not.toContain('Modern');
  expect(feed).toHaveBeenCalledTimes(2);
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  expect(document.activeElement === document.querySelector('.today-trigger')).toBe(true);
});

it('shares one simultaneous account check with Discover and prefers the verified scorecard over stale hints', async () => {
  account.mockResolvedValueOnce(Response.json({ accountId, daily: [main], custom: [], active: [] }));
  localStorage.setItem('ib:my-games:v1:account:' + accountId, JSON.stringify([
    { id: main.puzzleId, title: 'Old', at: 3, date, state: 'active', total: 9 },
  ]));
  await act(async () => root.render(<TodayProvider origin={location.origin} cutoff={date}>
    <TodayLinks active={false} /><DiscoverResults origin={location.origin} initiallyGuest={false} cutoff={date}>List</DiscoverResults>
  </TodayProvider>));
  expect(account).toHaveBeenCalledTimes(1);
  expect(badge()).toBe('1');
  await click('.today-trigger');
  const result = '/results?dailyPuzzleId=' + main.puzzleId + '&date=' + date + '&puzzleNumber=253';
  expect(document.querySelector('.player-navigation-brand')?.getAttribute('href')).toBe(result);
  expect(document.querySelector('.today-panel a')?.getAttribute('href')).toBe(result);
  expect(document.body.textContent).not.toContain('Resume');
});

it('keeps a shared check for the remaining subscriber and ignores a late reply after losing focus', async () => {
  const pending: { signal: AbortSignal; finish: (r: Response) => void }[] = [];
  vi.stubGlobal('fetch', (path: string, options: RequestInit) => path === '/api/daily/today' ? feed()
    : new Promise<Response>(finish => pending.push({ signal: options.signal!, finish })));
  const mount = (list: boolean) => act(async () => root.render(<TodayProvider origin={location.origin} cutoff={date}>
    <TodayLinks active={false} />
    {list && <DiscoverResults origin={location.origin} initiallyGuest={false} cutoff={date}>List</DiscoverResults>}
  </TodayProvider>));
  await mount(true);
  await mount(false);
  expect(pending).toHaveLength(1);
  expect(pending[0]!.signal.aborted).toBe(false);
  const previous = { accountId, daily: [main], custom: [], active: [] };
  await act(async () => { pending[0]!.finish(Response.json(previous)); });
  expect(badge()).toBe('1');
  await event('online');
  await event('blur');
  expect(pending[1]!.signal.aborted).toBe(true);
  await event('focus');
  await act(async () => {
    pending[2]!.finish(Response.json({ ...previous, accountId: accountId.slice(0, -1) + '8', daily: [] }));
  });
  await act(async () => { pending[1]!.finish(Response.json(previous)); });
  expect(badge()).toBe('2');
  expect(document.querySelector('.player-navigation-brand')?.getAttribute('href')).toBe('/daily/main/' + date);
});

it('keeps a fresh checkpoint over a stale shortcut, then reflects advances during play', async () => {
  const row = { id: main.puzzleId, title: 'All Eras', date, total: 9, state: 'active' as const, at: 2 };
  rememberGame(accountId, { ...row, at: 3 });
  account.mockResolvedValueOnce(Response.json({ accountId, daily: [], custom: [], active: [row] }));
  await render();
  await click('.today-trigger');
  const detail = () => document.querySelector('.today-panel a')?.textContent;
  expect(detail()).toContain('At bat 2');
  await act(async () => { rememberGame(accountId, { ...row, at: 4 }); });
  expect(detail()).toContain('At bat 4');
  expect(badge()).toBe('2');
  expect(account).toHaveBeenCalledTimes(1);
  await event('blur');
  account.mockResolvedValueOnce(Response.json({ accountId: accountId.slice(0, -1) + '8', daily: [], custom: [], active: [row] }));
  await event('focus');
  expect(detail()).toContain('At bat 2');
});

it('tracks advances after verification while Today is still loading, then resets on a fresh check', async () => {
  let release!: (response: Response) => void;
  feed.mockReturnValueOnce(new Promise<Response>(resolve => { release = resolve; }));
  const row = { id: main.puzzleId, title: 'All Eras', date, total: 9, state: 'active' as const, at: 2 };
  const snapshot = { accountId, daily: [], custom: [], active: [row] };
  rememberGame(accountId, { ...row, at: 3 });
  account.mockResolvedValueOnce(Response.json(snapshot));
  await render();
  expect(badge()).toBeUndefined();
  await act(async () => { rememberGame(accountId, { ...row, at: 5 }); });
  await act(async () => { release(Response.json({ date, rows: [primary, named] })); });
  await click('.today-trigger');
  const detail = () => document.querySelector('.today-panel a')?.textContent;
  expect(detail()).toContain('At bat 5');
  expect(badge()).toBe('2');
  expect(account).toHaveBeenCalledTimes(1);
  account.mockResolvedValueOnce(Response.json(snapshot));
  await event('blur');
  await event('focus');
  expect(detail()).toContain('At bat 2');
});

it('keeps focus inside Today as a focused row and the retry control disappear', async () => {
  vi.setSystemTime(new Date('2027-01-05T07:59:59Z'));
  await render(true);
  await click('.today-more');
  const panel = document.querySelector<HTMLElement>('.today-panel')!;
  panel.querySelector<HTMLAnchorElement>('a:last-child')!.focus();
  let release!: (response: Response) => void;
  feed.mockReturnValueOnce(new Promise<Response>(resolve => { release = resolve; }));
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(panel.textContent).toContain('Checking');
  expect(panel.contains(document.activeElement)).toBe(true);
  await act(async () => { release(Response.json({}, { status: 503 })); });
  panel.querySelector<HTMLButtonElement>('p button')!.focus();
  feed.mockReturnValueOnce(new Promise<Response>(resolve => { release = resolve; }));
  await click('.today-panel p button');
  expect(panel.contains(document.activeElement)).toBe(true);
  await act(async () => { release(Response.json({ date: '2027-01-05', rows: [] })); });
  expect(panel.textContent).toContain('No lineups');
  expect(panel.contains(document.activeElement)).toBe(true);
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  expect(document.activeElement === document.querySelector('.today-trigger')).toBe(true);
});

it('isolates unrelated device damage and fails closed for unreadable current official history', async () => {
  const key = 'initial-baseball:custom-guest-history:v1:custom-lineup-v2-' + accountId;
  localStorage.setItem(key, '{');
  const read = vi.spyOn(Storage.prototype, 'getItem');
  try {
    await render(true);
    expect(read).not.toHaveBeenCalledWith(key);
    expect(badge()).toBe('1');
    expect(document.querySelector('.today-more')).toBeTruthy();
    localStorage.setItem('initial-baseball:official-history:v1:' + named.puzzleId + ':' + date, '{');
    await event('storage');
    expect(badge()).toBeUndefined();
    expect(document.querySelector('.today-more')).toBeNull();
    await click('.today-trigger');
    expect(document.body.textContent).toContain('Couldn’t verify progress');
  } finally { read.mockRestore(); }
});

it('rechecks the catalog and owner once on a persisted restore across Pacific midnight', async () => {
  await render(true);
  await event('pagehide');
  vi.setSystemTime(new Date('2027-01-05T08:10:00Z'));
  const tomorrow = '2027-01-05';
  feed.mockResolvedValueOnce(Response.json({ date: tomorrow, rows: [
    { ...named, puzzleId: 'daily-ed-v1-' + accountId.slice(0, -1) + '8',
      puzzleDate: tomorrow, puzzleNumber: 254, title: 'New title' },
  ] }));
  await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
  await click('.today-trigger');
  expect(document.body.textContent).toContain('New title');
  expect(document.querySelector('.today-more')).toBeNull();
  expect(badge()).toBe('1');
  expect(feed).toHaveBeenCalledTimes(2);
  expect(account).toHaveBeenCalledTimes(2);
});

const facts = Array.from({ length: 9 }, (_, i) => ({ pitchNumber: i + 1, initials: 'P' + (i + 1),
  outcome: 'HR', hintsRevealed: 0, wrongGuesses: 0, resolution: 'correct' } as const));

const activePrimary = { id: main.puzzleId, title: 'All Eras', date, total: 9, state: 'active', at: 2 };
it.each([249, 250])('keeps confirmed results and active status with %i unrelated shortcuts', async count => {
  const custom = Array.from({ length: count }, (_, i) => ({
    id: 'custom-lineup-v2-123e4567-e89b-42d3-a456-' + String(i).padStart(12, '0'),
    title: 'Other', state: 'opened', at: 1, date: null, total: 9,
  }));
  for (const key of ['guest', 'account:' + accountId]) localStorage.setItem('ib:my-games:v1:' + key, JSON.stringify(custom));
  account.mockResolvedValueOnce(Response.json({ accountId, daily: [], custom: [], active: [activePrimary] }));
  rememberCompletedEdition(localStorage, 'Modern', { puzzle: { id: named.puzzleId, puzzleDate: date, puzzleNumber: 253 },
    rulesetVersion: 'points-v4', completedAtBats: facts });
  await act(async () => root.render(<TodayProvider origin={location.origin} cutoff={date}>
    <TodayLinks active /><MoreToday puzzleId={named.puzzleId} day={date} />
  </TodayProvider>));
  expect(badge()).toBe('1');
  await click('.today-more');
  expect(document.querySelector('.today-panel a')?.textContent).toContain('At bat 2');
  expect(document.querySelector('.today-panel a:last-child')?.getAttribute('href')).toBe(
    '/results?dailyPuzzleId=' + named.puzzleId + '&date=' + date + '&puzzleNumber=253');
  expect(document.body.textContent).not.toContain('Couldn’t verify');
  await render(); // The stored result must stand on its own after the footer unmounts.
  expect(badge()).toBe('1');
});

it('does not require guest shortcuts to verify a signed primary alone', async () => {
  localStorage.setItem('ib:my-games:v1:guest', '{');
  feed.mockResolvedValueOnce(Response.json({ date, rows: [primary] }));
  account.mockResolvedValueOnce(Response.json({ accountId, daily: [], custom: [], active: [activePrimary] }));
  await render();
  expect(badge()).toBe('1');
});

it.each(['device', 'guest', 'account', 'unavailable'])('keeps uncertainty for missing evidence (%s)', async source => {
  if (source === 'guest') account.mockResolvedValueOnce(Response.json({ error: 'authentication_required' }, { status: 401 }));
  if (source === 'unavailable') {
    account.mockResolvedValueOnce(Response.json({ accountId, daily: [main], custom: [], active: null }));
  } else if (source === 'account') {
    localStorage.setItem('ib:my-games:v1:account:' + accountId, '{');
  } else localStorage.setItem('ib:my-games:v1:guest', '{');
  await render(source !== 'account' && source !== 'guest');
  await click('.today-trigger');
  expect(badge()).toBeUndefined();
  expect(document.querySelector('.today-more')).toBeNull();
  expect(document.body.textContent).toContain('Couldn’t verify');
});

it('opens exact device history for a named finish across an account change', async () => {
  rememberCompletedEdition(localStorage, 'Modern', { puzzle: { id: named.puzzleId, puzzleDate: date, puzzleNumber: 253 },
    rulesetVersion: 'points-v4', completedAtBats: facts });
  await render(true);
  expect(badge()).toBeUndefined();
  await event('blur');
  account.mockResolvedValueOnce(Response.json({ accountId: accountId.slice(0, -1) + '8', daily: [], custom: [], active: [] }));
  await event('focus');
  await click('.today-trigger');
  expect(badge()).toBe('1');
  const result = document.querySelector('.today-panel a:last-child');
  expect(result?.getAttribute('href')).toBe('/results?dailyPuzzleId=' + named.puzzleId + '&date=' + date + '&puzzleNumber=253');
  expect(result?.textContent).toContain('36/36 pts');
  expect(document.querySelector('.today-more')).toBeNull();
});

it('retains the signed guest scorecard on device without carrying it into an account', async () => {
  const token = 'primary-daily-signed-attempt-v1.' + Buffer.from(JSON.stringify({ ...main, version: 1,
    attemptId: accountId, rulesetVersion: 'points-v4', owner: { kind: 'guest' }, atBats: facts })).toString('base64url') + '.signature';
  await deliverSignedGameCompletion(token, localStorage, async () => { throw Error('offline'); }, main);
  account.mockResolvedValueOnce(Response.json({ error: 'authentication_required' }, { status: 401 }));
  await render();
  await click('.today-trigger');
  expect(badge()).toBe('1');
  expect(document.querySelector('.today-panel a')?.textContent).toContain('36/36 pts');
  await event('blur');
  await event('focus');
  expect(badge()).toBe('2');
  expect(document.body.textContent).not.toContain('36/36 pts');
});
