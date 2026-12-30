'use client';

import { action } from '../gameLibrary';
import { useGameLibrary } from '../useGameLibrary';
import React, { createContext, useContext, useEffect, useMemo, useRef, useState, type Dispatch,
  type JSX, type ReactNode, type SetStateAction } from 'react';
import { readFeaturedTiles, type FeaturedLineupTile } from '../featuredLineup';

type Identity = Readonly<{
  kind: 'today' | 'named' | 'original-primary';
  puzzleId: string;
  puzzleDate: string;
  path: string;
}>;
type Admitted = Identity & { owner: symbol };
type IdentityContext = {
  current: Admitted | null;
  setCurrent: Dispatch<SetStateAction<Admitted | null>>;
};

const Context = createContext<IdentityContext | null>(null);

export function FeaturedLineupIdentityProvider({ children }: { children: ReactNode }): JSX.Element {
  const [current, setCurrent] = useState<Admitted | null>(null);
  const value = useMemo(() => ({ current, setCurrent }), [current]);
  return React.createElement(Context.Provider, { value }, children);
}

/** Mounted only by an admitted puzzle page, never inferred from a clicked URL. */
export function FeaturedLineupIdentity({ kind, puzzleId, puzzleDate, path }: Identity): null {
  const setCurrent = useContext(Context)?.setCurrent;
  useEffect(() => {
    if (!setCurrent) return;
    const owner = Symbol();
    setCurrent({ kind, puzzleId, puzzleDate, path, owner });
    return () => setCurrent(previous => previous?.owner === owner ? null : previous);
  }, [kind, puzzleId, puzzleDate, path, setCurrent]);
  return null;
}

type TileState = { path: string; tiles: FeaturedLineupTile[] };
const REQUEST_MS = 2000;
const FOCUS_COALESCE_MS = 500;

/** One mounted public nav request stream; abort on route exit/change or timeout. */
function useFeaturedTiles(path: string, disclosure: { current: HTMLDetailsElement | null }): FeaturedLineupTile[] {
  const [state, setState] = useState<TileState | null>(null);
  useEffect(() => {
    let disposed = false;
    let pending: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let started = -Infinity;

    let stale = true;
    async function refresh(): Promise<void> {
      if (disposed || pending || Date.now() - started < FOCUS_COALESCE_MS) return;
      stale = false;
      started = Date.now();
      const controller = new AbortController();
      pending = controller;
      setState({ path, tiles: [] });
      timer = setTimeout(() => controller.abort(), REQUEST_MS);
      try {
        const response = await fetch('/api/featured-lineups', {
          // Hosting protection may require its existing same-origin cookie; the fixed
          // endpoint never uses cookies for application admission or personalization.
          cache: 'no-store', credentials: 'same-origin', signal: controller.signal,
        });
        if (!response.ok) { stale = true; return; }
        const body: unknown = await response.json();
        if (!disposed && pending === controller && !controller.signal.aborted) {
          const tiles = body !== null && typeof body === 'object' && 'tiles' in body ? body.tiles : null;
          setState({ path, tiles: readFeaturedTiles(tiles) });
        }
      } catch { stale = true; /* Retry on later interest. Daily Nine stays available. */ }
      finally {
        if (timer !== undefined) clearTimeout(timer);
        if (pending === controller) pending = null;
      }
    }
    const node = disclosure.current;
    // Editing stays open-only. Elsewhere, start on intent, never on a closed mount.
    const editing = path === '/create' || path.startsWith('/account/creations/');
    const trigger = editing ? null : node?.querySelector('summary');
    function interested() {
      if (stale) void refresh();
    }
    function focus() {
      if (node?.open) void refresh();
      else if (Date.now() - started >= FOCUS_COALESCE_MS) stale = true;
    }
    function opened() {
      if (node?.open) interested();
    }
    trigger?.addEventListener('pointerenter', interested);
    trigger?.addEventListener('pointerdown', interested);
    trigger?.addEventListener('focus', interested);
    node?.addEventListener('toggle', opened);
    const visible = () => { if (document.visibilityState === 'visible') focus(); };
    if (node?.open || (trigger && document.activeElement === trigger)) interested();
    window.addEventListener('focus', focus);
    window.addEventListener('pageshow', focus);
    document.addEventListener('visibilitychange', visible);
    return () => {
      trigger?.removeEventListener('pointerenter', interested);
      trigger?.removeEventListener('pointerdown', interested);
      trigger?.removeEventListener('focus', interested);
      node?.removeEventListener('toggle', opened);
      disposed = true;
      pending?.abort();
      if (timer !== undefined) clearTimeout(timer);
      window.removeEventListener('focus', focus);
      window.removeEventListener('pageshow', focus);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [path, disclosure]);
  return state?.path === path ? state.tiles : [];
}

/** Native disclosure of ordinary navigation links; never a separate game selector state. */
export function FeaturedLineupDropdown({ path }: { path: string }): JSX.Element {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const tiles = useFeaturedTiles(path, disclosure);
  const [open,setOpen] = useState(false);
  const games = useGameLibrary(open);
  const admitted = useContext(Context)?.current;
  const current = admitted?.path === path ? admitted : null;
  const trigger = useRef<HTMLElement>(null);

  useEffect(() => {
    const dismissOutside = (event: Event) => {
      const node = disclosure.current;
      if (node?.open && event.target instanceof Node && !node.contains(event.target)) {
        node.open = false;
      }
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
    };
  }, []);

  // Optional metadata refresh discards stale links. If that removes the focused
  // option, return focus to the stable disclosure rather than the document body.
  useEffect(() => {
    const node = disclosure.current;
    if (node?.open && document.activeElement === document.body) trigger.current?.focus();
  }, [tiles]);

  const closeAfterSelection = () => {
    if (disclosure.current) disclosure.current.open = false;
  };
  return <details ref={disclosure} onToggle={event=>setOpen(event.currentTarget.open)} className="featured-lineup-dropdown" onKeyDown={event => {
    if (event.key !== 'Escape' || !event.currentTarget.open) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.open = false;
    trigger.current?.focus();
  }}>
    <summary ref={trigger}>
      <span>Lineups</span>
      <span className="featured-lineup-chevron" aria-hidden="true" />
    </summary>
    <div className="featured-lineup-strip" role="group" aria-label="Today's Highlighted Lineups">
      <a className="featured-lineup-tile" href="/" onClick={closeAfterSelection}
        aria-current={current?.kind === 'today' && path === '/' ? 'page' : undefined}>
        <span>Daily Nine</span>
        <small>{current?.kind === 'today' ? shortDate(current.puzzleDate) + ' · ' + action(games.find(game=>game.id===current.puzzleId && game.date===current.puzzleDate)) : 'Today'}</small>
      </a>
      {tiles.map(tile => <a key={tile.puzzleId} className="featured-lineup-tile" href={tile.href} onClick={closeAfterSelection}
        aria-current={current?.kind === tile.kind && current.puzzleId === tile.puzzleId
          && current.puzzleDate === tile.puzzleDate ? 'page' : undefined}>
        <span>{tile.title}</span>
        <small><time dateTime={tile.puzzleDate}>{shortDate(tile.puzzleDate)}</time>{tile.practice ? ' · Practice' : ' · ' + action(games.find(game=>game.id===tile.puzzleId && game.date===tile.puzzleDate))}</small>
      </a>)}
    </div>
  </details>;
}

function shortDate(date: string): string {
  return Number(date.slice(5, 7)) + '/' + Number(date.slice(8, 10));
}
