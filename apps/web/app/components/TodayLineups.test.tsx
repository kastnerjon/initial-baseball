// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DiscoverResults } from '../archive/DiscoverResults';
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
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(document.querySelector('.today-more')).toBeNull();
  await click('.today-trigger');
  expect(document.body.textContent).toContain('Couldn’t load');
  expect(document.body.textContent).not.toContain('Modern');
  expect(feed).toHaveBeenCalledTimes(2);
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
