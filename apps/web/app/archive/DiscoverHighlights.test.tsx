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
