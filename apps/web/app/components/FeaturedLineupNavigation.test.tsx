// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeaturedLineupIdentity, FeaturedLineupIdentityProvider } from './FeaturedLineupNavigation';
import { PlayerNavigation } from './PlayerNavigation';
import { featuredLineupPath, type FeaturedLineupTile } from '../featuredLineup';

const state = vi.hoisted(() => ({ path: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => state.path }));
(globalThis as Record<string, unknown>).React = React;
const named = { kind: 'named', puzzleId: 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08', puzzleDate: '2026-12-16' } as const;
const tile: FeaturedLineupTile = { ...named, href: featuredLineupPath(named), title: 'Long Named Lineup', practice: true };
const namedPath = '/daily/editions/' + named.puzzleId;
let root: Root, host: HTMLDivElement;
const fetchMock = vi.fn<typeof fetch>();

function response(tiles: FeaturedLineupTile[] = [tile]) {
  return new Response(JSON.stringify({ tiles }));
}
async function interest(type = 'pointerenter') {
  await act(async () => {
    host.querySelector('.featured-lineup-dropdown summary')!.dispatchEvent(new Event(type));
  });
}
function selected() { return [...host.querySelectorAll('.featured-lineup-strip [aria-current]')].map(node => node.getAttribute('href')); }
function render(path: string, identity?: React.ReactNode, enabled = true, createAvailable = false, archiveAvailable = true, chooserAvailable = true, accountOrigin: string | null = null, customAvailable = false) {
  state.path = path;
  return act(async () => {
    root.render(<FeaturedLineupIdentityProvider>
      <PlayerNavigation chooserAvailable={chooserAvailable} archiveAvailable={archiveAvailable} createAvailable={createAvailable} featuredAvailable={enabled} accountOrigin={accountOrigin} customAvailable={customAvailable} />
      {identity}
    </FeaturedLineupIdentityProvider>);
  });
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount()); host.remove();
  vi.unstubAllGlobals(); vi.useRealTimers();
});

describe('optional featured navigation', () => {
  it('renders permanent navigation immediately; exact admitted identity only, no last-click state', async () => {
    let resolve!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    await render(namedPath);
    expect(host.textContent).toContain('Daily Nine');
    expect(host.querySelector('.featured-lineup-dropdown summary')?.textContent).toBe("Lineups");
    expect(host.querySelector('.featured-lineup-strip')?.getAttribute('aria-label')).toBe("Today's Highlighted Lineups");
    expect(host.querySelector('.player-navigation-inner .featured-lineup-strip')).not.toBeNull();
    expect(host.querySelector<HTMLDetailsElement>('.featured-lineup-dropdown')?.open).toBe(false);
    expect(host.textContent).toContain('My Account');
    expect(host.textContent).not.toContain(tile.title);
    expect(selected()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    await interest('focus');
    await act(async () => { resolve(response()); });
    expect(host.textContent).toContain('Practice');
    expect(host.querySelector('.featured-lineup-tile[href="'+tile.href+'"] span')?.textContent).toBe(tile.title);
    expect(selected()).toEqual([]);
    await render(namedPath, <FeaturedLineupIdentity {...named} path={namedPath} puzzleDate="2026-12-15" />);
    expect(selected()).toEqual([]);
    await render(namedPath, <FeaturedLineupIdentity {...named} path={namedPath} />);
    expect(selected()).toEqual([tile.href]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/featured-lineups');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ credentials: 'same-origin', cache: 'no-store' });
  });

  it('aborts a stale route request and never applies its result on a new route', async () => {
    let resolveOld!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(r => { resolveOld = r; }));
    fetchMock.mockResolvedValueOnce(response([]));
    await render('/');
    await interest();
    const first = fetchMock.mock.calls[0]?.[1]?.signal;
    await render('/archive');
    expect(first?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await interest('pointerdown');
    await act(async () => { resolveOld(response()); });
    expect(host.textContent).not.toContain(tile.title);
    expect(selected()).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('defers closed-menu refresh until open, refreshes on focus, coalesces events, clears stale tiles on failure, and excludes private routes', async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(response()).mockRejectedValueOnce(new Error('offline'));
    await render('/', <FeaturedLineupIdentity kind="today" puzzleId="daily-current" puzzleDate="2026-12-16" path="/" />);
    expect(selected()).toEqual(['/']);
    await interest();
    expect(host.textContent).toContain(tile.title);
    await act(async () => { await vi.advanceTimersByTimeAsync(600);
      window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('focus')); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async()=>{
      const details=host.querySelector('details')!;
      details.open=true;
      details.dispatchEvent(new Event('toggle'));
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(host.textContent).not.toContain(tile.title);
    expect(host.textContent).toContain('Daily Nine');
    await render('/admin/daily');
    expect(host.textContent).toBe('');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); window.dispatchEvent(new Event('focus')); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('defers featured reads on Create and avoids duplicate primary links when chooser is disabled', async () => {
    await render('/create', undefined, true, true);
    expect(host.textContent).toContain('Create');
    await interest();
    expect(host.querySelector('.featured-lineup-dropdown summary')?.textContent).toBe('Lineups');
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(response([]));
    await render('/', undefined, true, false, false, false);
    expect(host.textContent).toContain('Daily Nine');
    expect(host.querySelector('.player-navigation-inner > a[href="/"]:not(.player-navigation-brand)')).toBeNull();
    await render('/', undefined, false, false, false, false);
    expect(host.textContent).toContain('Today');
  });

  it('coalesces hover, tap, keyboard and native opening, with no closed-page traffic', async () => {
    fetchMock.mockResolvedValueOnce(response());
    await render('/');
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(fetchMock).not.toHaveBeenCalled();
    await interest();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await interest('pointerdown');
    await interest('focus');
    await act(async () => {
      const details = host.querySelector('details')!;
      details.open = true;
      details.dispatchEvent(new Event('toggle'));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain(tile.title);
  });

  it('loads on native opening without a prior input event and retries a failure on later interest', async () => {
    vi.useFakeTimers();
    fetchMock.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response());
    await render('/');
    const details = host.querySelector('details')!;
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new Event('toggle'));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Daily Nine');
    await act(async () => { details.open = false; await vi.advanceTimersByTimeAsync(600); });
    await interest();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain(tile.title);
  });

  it('dismisses on Escape, outside pointer/focus and route changes', async () => {
    fetchMock.mockResolvedValue(response());
    await render('/');
    const details = host.querySelector<HTMLDetailsElement>('.featured-lineup-dropdown')!;
    const summary = details.querySelector<HTMLElement>('summary')!;
    const option = details.querySelector<HTMLAnchorElement>('.featured-lineup-tile')!;
    details.open = true; option.focus();
    await act(async () => { option.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    details.open = true;
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(details.open).toBe(false);
    details.open = true;
    host.querySelector<HTMLAnchorElement>('a[href="/archive"]')!.focus();
    expect(details.open).toBe(false);
    details.open = true;
    await render('/archive');
    expect(host.querySelector<HTMLDetailsElement>('.featured-lineup-dropdown')?.open).toBe(false);
  });

  it('uses the account hub only on the configured origin, with local results elsewhere', async () => {
    const origin = window.location.origin;
    const accountLink = () => host.querySelector('.player-navigation a[href="/account"]');
    const resultsLink = () => host.querySelector('.player-navigation a[href="/results"]');
    await render('/', undefined, false, true, true, true, origin);
    expect(accountLink()?.textContent).toBe('My Account');
    expect(resultsLink()).toBeNull();
    for (const path of ['/account', '/account/creations', '/account/creations/custom-lineup-v2-907f33db-c38f-43c3-8e6b-a3aaf19bbd08', '/results']) {
      await render(path, undefined, false, true, true, true, origin);
      expect(accountLink()?.getAttribute('aria-current')).toBe(path === '/account' ? 'page' : 'location');
    }
    await render('/custom/custom-lineup-v2-907f33db-c38f-43c3-8e6b-a3aaf19bbd08', undefined, false, false, true, true, origin, true);
    expect(accountLink()?.textContent).toBe('My Account');
    await render('/', undefined, false, true, true, true, 'https://other.example');
    expect(accountLink()).toBeNull();
    expect(resultsLink()?.textContent).toBe('My Account');
    await render('/results', undefined, false, true, true, true, 'https://other.example');
    expect(resultsLink()?.getAttribute('aria-current')).toBe('page');
    await render('/account', undefined, false, true, true, true, 'https://other.example');
    expect(host.textContent).toBe('');
    await render('/', undefined, false, true, true, true, null);
    expect(resultsLink()?.textContent).toBe('My Account');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the legacy navigation and makes no request with the feature disabled', async () => {
    await render('/', undefined, false);
    expect(host.querySelector('.featured-lineup-strip')).toBeNull();
    expect(host.textContent).toContain('Discover');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
