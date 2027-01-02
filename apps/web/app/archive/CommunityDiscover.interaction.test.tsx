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

it('matches padded or unpadded Community dates without widening literal titles in All',()=>{
  const fixture={...data,items:[{...short,publishedAt:'2027-01-04T23:59:00Z'}]};
  for(const term of ['1/4','01/04','1/4/2027','01/04/2027','2027-01-04']){
    expect(communityRows(fixture,term,'Newest','',true)).toEqual(fixture.items);
    expect(communityRows(fixture,term,'Newest','')).toEqual([]);
  }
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
  afterEach(() => { act(() => root.unmount()); history.replaceState(null, ''); host.remove(); vi.unstubAllGlobals(); });
  it('loads once, then searches titles and creators, filters and sorts locally', async () => {
    await act(async () => root.render(<React.StrictMode><CommunityDiscover /></React.StrictMode>));
    expect(host.textContent).not.toContain('10.0 / 12');
    expect(host.textContent).toContain('3 at-bats');
    expect(host.textContent).toContain('by José · Dec 27 · Easy · 4 plays');
    expect(host.textContent).toContain('Unrated · 0 plays');
    expect(host.querySelectorAll('.lineup-badge')[1]?.textContent).toBe('3');
    expect([...host.querySelectorAll('.lineup-list > li')].map(row => row.querySelector('.lineup-badge')?.getAttribute('data-difficulty')))
      .toEqual(['Unrated', 'Easy', 'Hard']);
    const input = host.querySelector('input')!;
    const type = (value: string) => act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    type('12/26');
    expect(host.querySelector('.lineup-row')?.getAttribute('href')).toBe('/custom/long');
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
      expect(links[0]?.textContent).toContain('Easy · 4 plays');
      const sort = host.querySelector<HTMLSelectElement>('[aria-label="Sort community lineups"]')!;
      for (const option of sort.options) {
        act(() => { sort.value = option.value; sort.dispatchEvent(new Event('change', { bubbles: true })); });
        const row = host.querySelector('[href="/custom/' + id + '"]')!;
        expect(row.textContent?.match(/4 plays/g)).toHaveLength(1);
        expect(row.textContent).toContain('At bat 2 of 3');
        expect(row.textContent?.includes('1 this week')).toBe(option.value === 'This Week');
      }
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
    expect(host.textContent).toContain('Hard · 4 plays');
    expect(host.textContent).toContain('0 this week');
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
  const accountId = '123e4567-e89b-42d3-a456-426614174099';
  const creatorKey = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const owned = { accountId, asOf, items: [{ ...long, creatorKey }] };
  it('distinguishes sign-in, no listings and errors and never falls back to the public feed', async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ ...owned, items: [] }))
      .mockResolvedValueOnce(new Response('private', { status: 503 }));
    await act(async () => root.render(<CommunityDiscover mine />));
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/account');
    const restore = () => act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
    await restore();
    expect(host.textContent).toContain('no public lineups');
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/account/creations');
    await restore();
    expect(host.textContent).toContain('unavailable');
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/archive?tab=mine');
    expect(request.mock.calls.map(call => call[0])).toEqual(Array(3).fill('/api/account/public-lineups'));
  });
  it('rechecks ownership on foreground, ignores a late response and reads hints for the verified owner only', async () => {
    const id = 'custom-lineup-v2-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
    const key = 'ib:my-games:v1:account:' + accountId;
    localStorage.setItem(key, JSON.stringify([{id, title:'private', date:null, at:2, total:3, state:'active'}]));
    const first = { ...owned, items: [{ ...short, puzzleId: id, creatorKey }] };
    let release!: (res: Response) => void;
    request.mockResolvedValueOnce(Response.json(first)).mockReturnValueOnce(new Promise<Response>(resolve => { release = resolve; }))
      .mockResolvedValueOnce(Response.json({ ...first, accountId: '223e4567-e89b-42d3-a456-426614174099' }));
    try {
      await act(async () => root.render(<React.StrictMode><CommunityDiscover mine /></React.StrictMode>));
      expect(request).toHaveBeenCalledOnce();
      expect(host.textContent).toContain('Resume');
      expect(host.textContent).not.toContain(accountId);
      act(() => { window.dispatchEvent(new Event('blur')); });
      expect(host.querySelector('.lineup-row')).toBeNull();
      await act(async () => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('focus')); });
      await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
      await act(async () => { release(Response.json(owned)); });
      expect(host.textContent).toContain('Short');
      expect(host.textContent).not.toContain('Long');
      expect(host.textContent).not.toContain('Resume');
      expect(request).toHaveBeenCalledTimes(3);
    } finally { localStorage.removeItem(key); }
  });
  it('restores filters on Back without adding private identity or per-row requests', async () => {
    request.mockImplementation(async () => Response.json(owned));
    await act(async () => root.render(<CommunityDiscover mine />));
    const select = host.querySelector('select')!;
    act(() => { select.value = '1'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(host.textContent).toContain('No lineups match');
    expect(request).toHaveBeenCalledOnce();
    expect(JSON.stringify(history.state)).not.toContain(accountId);
    await act(async () => root.render(null));
    await act(async () => root.render(<CommunityDiscover mine />));
    expect(host.querySelector('select')?.value).toBe('1');
    expect(host.textContent).toContain('No lineups match');
    expect(request).toHaveBeenCalledTimes(2);
  });
});
