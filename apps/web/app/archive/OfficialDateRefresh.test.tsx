// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TodayLinks, TodayProvider } from '../components/TodayLineups';
import { DiscoverScoreTable } from './DiscoverScoreTable';

const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const jan3 = '2027-01-03', jan4 = '2027-01-04';
function primary(puzzleDate: string) {
  return { puzzleDate, puzzleId: 'daily-' + puzzleDate + '-editorial-12345678', puzzleNumber: puzzleDate === jan3 ? 252 : 253,
    title: puzzleDate === jan3 ? 'Daily Nine' : 'All Eras', kind: 'primary', difficulty: 'Medium' };
}
function table(today: string, options: { month?: string; day?: string; strip?: boolean } = {}) {
  const rows = (today === jan4 ? [jan4, jan3] : [today]).map(date => ({
    date, title: primary(date).title, href: '/daily/main/' + date, status: 'Play / resume', identity: primary(date),
  }));
  return <DiscoverScoreTable display={{ today, earliest: '2026-12', ...options }} rows={rows}
    history={{ status: 'ready', unreadableRecords: 0, games: [] }} saved={new Set([primary(jan3).puzzleId])} />;
}

let root: ReturnType<typeof createRoot>;
const render = (view: React.ReactNode) => act(async () => root.render(view));
const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(1100); });
const restore = () => act(async () => {
  window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('focus'));
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers().setSystemTime(new Date('2027-01-04T07:59:59Z'));
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  expect(router.push).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
});

it('refreshes Official once alongside Today and retires yesterday’s label even if the server is delayed', async () => {
  const feed = vi.fn().mockResolvedValueOnce(Response.json({ date: jan3, rows: [primary(jan3)] }))
    .mockResolvedValueOnce(Response.json({ date: jan4, rows: [primary(jan4)] }));
  vi.stubGlobal('fetch', feed);
  const show = (today: string) => render(<TodayProvider origin={null} cutoff={jan3}>
    <TodayLinks active={false} />{table(today)}
  </TodayProvider>);
  await show(jan3);
  const previous = document.querySelector<HTMLAnchorElement>('.official-dates a')!;
  previous.focus();
  expect(previous.textContent).toContain('TodayJan 3');
  expect(router.refresh).not.toHaveBeenCalled();
  await tick();
  expect(router.refresh).toHaveBeenCalledOnce();
  expect(previous.textContent).not.toContain('Today');
  expect(previous.getAttribute('aria-label')).not.toContain('Today');
  expect(document.querySelector('.lineup-row')?.getAttribute('href')).toBe('/daily/main/' + jan3);
  await show(jan4); // Server props arrive for the unchanged URL.
  expect(document.activeElement).toBe(previous);
  expect(document.querySelector('.official-dates a')?.textContent).toContain('TodayJan 4');
  expect(document.querySelector('.lineup-row')?.getAttribute('href')).toBe('/daily/main/' + jan4);
  await act(async () => { document.querySelector<HTMLButtonElement>('.today-trigger')!.click(); });
  expect(document.querySelector('.today-panel time')?.getAttribute('datetime')).toBe(jan4);
  expect(feed).toHaveBeenCalledTimes(2);
  expect(router.refresh).toHaveBeenCalledOnce();
});

it.each([undefined, '2027-01'])('keeps the selected day and saved action on a persisted return (%s)', async month => {
  const options = { day: jan3, ...(month ? { month } : {}) };
  await render(table(jan3, options));
  await act(async () => { window.dispatchEvent(new Event('pagehide')); });
  await tick();
  expect(router.refresh).not.toHaveBeenCalled();
  await restore();
  await restore();
  expect(router.refresh).toHaveBeenCalledOnce();
  await render(table(jan4, options));
  expect(document.querySelector('a[aria-current="date"]')?.getAttribute('href')).toContain('day=' + jan3);
  expect(document.querySelector('a[href$="day=' + jan4 + '"]')).toBeTruthy();
  expect(document.querySelector('.lineup-row')?.textContent).toContain('Resume');
  expect(document.querySelector('.lineup-row')?.getAttribute('href')).toBe('/daily/main/' + jan3);
  expect(router.refresh).toHaveBeenCalledOnce();
});

it('waits for a background calendar to become visible and keeps its month across a summer boundary', async () => {
  vi.setSystemTime(new Date('2027-07-01T06:59:59Z'));
  await render(table('2027-06-30', { month: '2027-06' }));
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await tick();
  expect(router.refresh).not.toHaveBeenCalled();
  visibility.mockReturnValue('visible');
  await restore();
  expect(router.refresh).toHaveBeenCalledOnce();
  expect(document.querySelector('[aria-label="Next month"]')).toBeNull();
  await render(table('2027-07-01', { month: '2027-06' }));
  expect(document.querySelector('.month-nav h2')?.textContent).toBe('June 2027');
  expect(document.querySelector('[aria-label="Next month"]')?.getAttribute('href')).toBe('/archive?month=2027-07');
});

it('updates a restored stale fallback strip only once and stops observing after leaving Discover', async () => {
  await tick();
  await render(<React.StrictMode>{table(jan3, { strip: true })}</React.StrictMode>);
  await restore();
  expect(router.refresh).toHaveBeenCalledOnce();
  expect(document.querySelector('.daily-strip a')?.textContent).not.toContain('Today');
  await render(<p>Game</p>);
  vi.setSystemTime(new Date('2027-01-05T09:00:00Z'));
  await restore();
  expect(router.refresh).toHaveBeenCalledOnce();
});

it('retires stale labels offline and refreshes only once on reconnect', async () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await render(table(jan3));
  await tick();
  expect(document.querySelector('.official-dates a')?.textContent).not.toContain('Today');
  expect(router.refresh).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  await act(async () => {
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('online'));
  });
  expect(router.refresh).toHaveBeenCalledOnce();
});

const waitForRetry = () => act(async () => { await vi.advanceTimersByTimeAsync(10000); });
const signal = (name: string) => act(async () => { window.dispatchEvent(new Event(name)); });

it('retries an unacknowledged rollover once, then waits for a new foreground signal', async () => {
  await render(table(jan3));
  await tick(); // No new props arrive, even though the browser reports online.
  await waitForRetry();
  expect(router.refresh).toHaveBeenCalledTimes(2);
  await waitForRetry();
  await waitForRetry();
  expect(router.refresh).toHaveBeenCalledTimes(2);
  await signal('focus');
  await restore();
  expect(router.refresh).toHaveBeenCalledTimes(3);
  await render(table(jan4));
  await waitForRetry();
  await restore();
  await signal('online');
  expect(router.refresh).toHaveBeenCalledTimes(3);
  expect(document.querySelector('.official-dates a')?.textContent).toContain('TodayJan 4');
});

it('coalesces a fast reconnect after failed refresh and defers further attempts while offline', async () => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  await render(table(jan3, { strip: true }));
  await tick();
  online.mockReturnValue(false);
  await waitForRetry();
  expect(router.refresh).toHaveBeenCalledOnce();
  online.mockReturnValue(true);
  await signal('online');
  await signal('online');
  await restore();
  expect(router.refresh).toHaveBeenCalledTimes(2);
  await waitForRetry();
  expect(router.refresh).toHaveBeenCalledTimes(3);
  await waitForRetry();
  expect(router.refresh).toHaveBeenCalledTimes(3);
});

it('cancels stale retries on hide and unmount, then revalidates on a persisted return', async () => {
  await render(table(jan3, { month: '2027-01', day: jan3 }));
  await tick();
  await signal('pagehide');
  await signal('online');
  await waitForRetry();
  expect(router.refresh).toHaveBeenCalledOnce();
  await restore();
  expect(router.refresh).toHaveBeenCalledTimes(2);
  await signal('online');
  await render(<p>Game</p>);
  await waitForRetry();
  await restore();
  await signal('online');
  expect(router.refresh).toHaveBeenCalledTimes(2);
});
