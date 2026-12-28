// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommunityDiscover, communityRows } from './CommunityDiscover';

const asOf = '2026-12-27T10:00:00Z';
const short = { puzzleId: 'short', title: 'Short', creator: 'José', atBats: 3, publishedAt: '2026-12-27T00:00:00Z',
  plays: 4, weekPlays: 1, average: 10 };
const long = { ...short, puzzleId: 'long', title: 'Long', creator: 'Sam', atBats: 10,
  publishedAt: '2026-12-26T23:59:59Z', weekPlays: 2, average: 12 };
const idle = { ...short, puzzleId: 'idle', title: 'Idle', plays: 0, weekPlays: 0, average: null };
// Same order as the RPC. Publication timestamps may differ below JS millisecond precision.
const data = { asOf, items: [idle, short, long] };

it('ranks the whole snapshot with deterministic ties, UTC boundaries and length-adjusted difficulty', () => {
  expect(communityRows(data, '', 'Newest', '')).toEqual([idle, short, long]);
  expect(communityRows(data, '', 'New Today', '')).toEqual([idle, short]);
  expect(communityRows(data, '', 'All Time', '')).toEqual([long, short, idle]);
  expect(communityRows(data, '', 'Difficulty', '')).toEqual([long, short, idle]);
  expect(communityRows(data, '', 'Avg Score', '')).toEqual([long, short, idle]);
  expect(communityRows(data, '', 'Newest', '3')).toEqual([long]);
  const zero = { ...short, puzzleId: 'zero', average: 0, plays: 5 };
  expect(communityRows({ asOf, items: [...data.items, zero] }, '', 'This Week', '')).toEqual([long, zero, short, idle]);
  expect(communityRows({ asOf, items: [idle, zero] }, '', 'Difficulty', '')).toEqual([zero, idle]);
});

describe('Community Discover', () => {
  let root: Root, host: HTMLDivElement;
  const request = vi.fn();
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.stubGlobal('fetch', request.mockReset().mockResolvedValue(Response.json(data)));
    host = document.createElement('div'); document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('loads once, then searches titles and creators, filters and sorts locally', async () => {
    await act(async () => root.render(<React.StrictMode><CommunityDiscover /></React.StrictMode>));
    expect(host.textContent).not.toContain('10.0 / 12');
    expect(host.textContent).toContain('by José · 4 plays · Easy');
    expect([...host.querySelectorAll('.lineup-list > li')].map(row => row.querySelector('.lineup-badge')?.getAttribute('data-difficulty')))
      .toEqual(['Unrated', 'Easy', 'Hard']);
    const input = host.querySelector('input')!;
    const type = (value: string) => act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    type(' JOSE ');
    expect(host.querySelectorAll('.lineup-list > li')).toHaveLength(2);
    type('long');
    expect(host.querySelector('.lineup-row')?.getAttribute('href')).toBe('/custom/long');
    type('missing');
    expect(host.textContent).toContain('No lineups match');
    act(() => host.querySelector<HTMLButtonElement>('.discover-clear')!.click());
    const sort = host.querySelectorAll('select')[1]!;
    act(() => { sort.value = 'This Week'; sort.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(host.querySelector('.lineup-row')?.textContent).toContain('Long');
    expect(request).toHaveBeenCalledOnce();
  });
  it('renders progress only for matching Custom IDs and keeps reporting separate', async () => {
    const id = 'custom-lineup-v2-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
    const key = 'ib:my-games:v1:guest';
    localStorage.setItem(key, JSON.stringify([{id, title:'Private local title', date:null, at:2, total:3, state:'active'}]));
    try {
      request.mockResolvedValueOnce(Response.json({ asOf, items: [{ ...short, puzzleId: id }, long] }));
      await act(async () => root.render(<CommunityDiscover />));
      const links = host.querySelectorAll('.lineup-row');
      expect(links[0]?.textContent).toContain('At bat 2 of 3');
      expect(links[0]?.textContent).toContain('Resume');
      expect(links[1]?.textContent).toContain('Play');
      expect(host.textContent).not.toContain('Private local title');
      expect(request).toHaveBeenCalledOnce();
    } finally { localStorage.removeItem(key); }
  });
  it('distinguishes zero weekly finishes from missing score data', async () => {
    request.mockResolvedValueOnce(Response.json({ asOf, items: [{ ...long, weekPlays: 0 }, idle] }));
    await act(async () => root.render(<CommunityDiscover />));
    const sort = host.querySelectorAll('select')[1]!;
    act(() => { sort.value = 'This Week'; sort.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(host.textContent).toContain('No finishes in the last 7 days.');
    expect(host.textContent).toContain('4 total');
    expect(host.textContent).not.toContain('12.0 / 40');
    expect(host.textContent).toContain('Unrated');
  });
  it('does not treat a failed request as an empty library or reveal its response', async () => {
    request.mockResolvedValueOnce(new Response('PRIVATE', { status: 503 }));
    await act(async () => root.render(<CommunityDiscover />));
    expect(host.textContent).toContain('unavailable');
    expect(host.textContent).not.toContain('PRIVATE');
  });
  it('submits only the selected lineup and reason, and handles missing sign-in', async () => {
    await act(async () => root.render(<CommunityDiscover />));
    const show = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = vi.fn();
    try {
      const flag = host.querySelector<HTMLButtonElement>('[aria-label="Report Long"]')!;
      expect(flag.closest('a')).toBeNull();
      expect(flag.getAttribute('aria-haspopup')).toBe('dialog');
      expect(flag.querySelector('svg')?.getAttribute('width')).toBe('13');
      act(() => flag.click());
      const form = host.querySelector('dialog form')!;
      form.querySelector('select')!.value = 'spoiler';
      request.mockResolvedValueOnce(new Response(null, { status: 401 }));
      await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
      expect(JSON.parse(request.mock.calls[1]![1].body)).toEqual({ action: 'report', puzzleId: 'long', reason: 'spoiler' });
      expect(host.textContent).toContain('Sign in to report');
    } finally { HTMLDialogElement.prototype.showModal = show; }
  });
});
