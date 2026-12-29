// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DiscoverHighlights } from './DiscoverHighlights';
import { HighlightsProvider, PostgameHighlights } from '../components/PostgameHighlights';
import { getPacificDailyDateString } from '../getPacificDailyDateString';

const custom = { puzzleId:'custom-lineup-v2-629e3661-2b75-4fba-9c67-d068565efae4', title:'My nine', creator:'Fan',
  creatorKey:'de0c2065-005c-4daf-9c7b-51932937e87d', publishedAt:'2026-12-17T23:00:00Z', plays:5 };
const themed = { puzzleId:'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08', title:'Mets',
  puzzleDate:'2026-12-07',puzzleNumber:225,plays:3 };
const hot = () => Response.json({ kind:'hot',items:[custom,themed] });
let host: HTMLElement, root: Root;
const request = vi.fn();

beforeEach(() => {
  Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT:true});
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal('fetch', request);
  request.mockReset().mockImplementation(async () => hot());
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

async function switchTabs() {
  const visibility = vi.spyOn(document, 'visibilityState', 'get');
  try {
    for (const state of ['hidden', 'visible'] as const) {
      visibility.mockReturnValue(state);
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    }
  } finally { visibility.mockRestore(); }
}

it('discards successful picks while hidden and reads current listings on return', async () => {
  await act(async () => root.render(<DiscoverHighlights />));
  expect(host.textContent).toContain('My nine');
  request.mockResolvedValueOnce(Response.json({ kind:'recent', items:[] }));
  await switchTabs();
  expect(host.textContent).not.toContain('My nine');
  expect(host.textContent).toContain('No other lineups yet.');
  expect(request).toHaveBeenCalledTimes(2);
});

it('links both public sources, the creator and report separately and refreshes on persisted return', async () => {
  await act(async () => root.render(<DiscoverHighlights />));
  expect(host.textContent).toContain('Hot lineups');
  expect(host.textContent).toContain('5 plays');
  expect(host.querySelector('a.lineup-creator')?.getAttribute('href')).toBe('/archive?tab=community&creator='+custom.creatorKey);
  expect(host.querySelector('button[aria-label="Report My nine"]')).not.toBeNull();
  expect(host.querySelector('a.lineup-primary')?.getAttribute('href')).toBe('/custom/'+custom.puzzleId);
  expect(host.querySelector('a.lineup-row')?.getAttribute('href')).toBe('/daily/editions/'+themed.puzzleId+'?date='+themed.puzzleDate);
  expect(request).toHaveBeenCalledTimes(1);
  request.mockResolvedValueOnce(Response.json({ kind:'recent',items:[{...themed,plays:null}] }));
  act(() => { window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})); });
  expect(host.textContent).not.toContain('My nine');
  await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})); });
  expect(host.textContent).toContain('Recent lineups');
  expect(host.textContent).not.toContain('plays');
  expect(host.textContent).not.toContain('My nine');
  expect(request).toHaveBeenCalledTimes(2);
});

it('offers Browse all on failure and lets the player retry', async () => {
  request.mockResolvedValueOnce(new Response('', {status:503}));
  await act(async () => root.render(<DiscoverHighlights />));
  expect(host.querySelector('a')?.getAttribute('href')).toBe('/archive?tab=all');
  await act(async () => host.querySelector('button')!.click());
  expect(host.textContent).toContain('Hot lineups');
});

it('keeps postgame reads off disabled, old and offscreen results', async () => {
  const today = getPacificDailyDateString();
  let show!: () => void;
  vi.stubGlobal('IntersectionObserver',class {
    constructor(cb: (x: {isIntersecting:boolean}[]) => void) { show = () => cb([{isIntersecting:true}]); }
    observe() {} disconnect() {}
  });
  await act(async () => root.render(<PostgameHighlights day={today} />));
  await act(async () => root.render(<HighlightsProvider><PostgameHighlights day="2026-01-01" /></HighlightsProvider>));
  expect(host.querySelector('section')).toBeNull();
  await act(async () => root.render(<HighlightsProvider><PostgameHighlights day={today} /></HighlightsProvider>));
  await vi.waitFor(() => expect(show).toBeDefined());
  expect(request).not.toHaveBeenCalled();
  await act(async () => { show(); show(); });
  expect(request).toHaveBeenCalledTimes(1);
  expect(host.querySelector('a')?.getAttribute('href')).toBe('/archive');
});

it('waits for explicit retry after failure and ignores a late response from the previous visit', async () => {
  let intersect!: (visible: boolean) => void;
  vi.stubGlobal('IntersectionObserver', class {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
      intersect = visible => cb([{ isIntersecting: visible }]);
    }
    observe() {} disconnect() {}
  });
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await act(async () => root.render(<DiscoverHighlights postgameDay={getPacificDailyDateString()} />));
  await act(async () => intersect(true));
  await act(async () => { intersect(false); intersect(true); });
  await switchTabs();
  expect(request).toHaveBeenCalledTimes(1);
  expect(host.querySelector('button')?.textContent).toBe('Try again');
  let finish!: (value: Response) => void;
  request.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }));
  await act(async () => host.querySelector('button')!.click());
  await act(async () => intersect(true));
  const signal = request.mock.calls[1]![1].signal;
  request.mockResolvedValueOnce(Response.json({ kind:'recent', items:[] }));
  act(() => { window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})); });
  expect(signal.aborted).toBe(true);
  await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})); });
  await act(async () => finish(hot()));
  expect(host.textContent).toContain('No other lineups yet.');
  expect(host.textContent).not.toContain('My nine');
  expect(request).toHaveBeenCalledTimes(3);
});

it('aborts a slow postgame read once and keeps the retry control stable on scroll', async () => {
  let intersect!: (visible: boolean) => void;
  vi.stubGlobal('IntersectionObserver', class {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
      intersect = visible => cb([{ isIntersecting: visible }]);
    }
    observe() {} disconnect() {}
  });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    request.mockImplementationOnce(() => new Promise<Response>(() => {}));
    await act(async () => root.render(<DiscoverHighlights postgameDay={getPacificDailyDateString()} />));
    await act(async () => intersect(true));
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(request.mock.calls[0]![1].signal.aborted).toBe(true);
    await act(async () => { intersect(false); intersect(true); });
    await switchTabs();
    expect(request).toHaveBeenCalledTimes(1);
    expect(host.querySelector('button')?.textContent).toBe('Try again');
  } finally { vi.useRealTimers(); }
});

it.each(['2026-12-30T08:00:00Z', '2027-03-15T07:00:00Z', '2027-11-08T08:00:00Z'])(
  'retires a mounted postgame section at Pacific midnight %s', async midnight => {
    vi.useFakeTimers({ toFake:['Date','setTimeout','clearTimeout'] }).setSystemTime(Date.parse(midnight) - 1000);
    try {
      const today = getPacificDailyDateString();
      await act(async () => root.render(<HighlightsProvider><PostgameHighlights day={today} /></HighlightsProvider>));
      await vi.dynamicImportSettled();
      await act(async () => { await vi.advanceTimersByTimeAsync(999); });
      expect(host.textContent).toContain('Hot lineups');
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(host.querySelector('section')).toBeNull();
      await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})); });
      expect(request).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
