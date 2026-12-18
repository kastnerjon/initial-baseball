'use client';

import React, { createContext, useContext, useEffect, useMemo, useState, type Dispatch,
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
function useFeaturedTiles(path: string): FeaturedLineupTile[] {
  const [state, setState] = useState<TileState | null>(null);
  useEffect(() => {
    let disposed = false;
    let pending: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let started = -Infinity;

    async function refresh(): Promise<void> {
      if (disposed || pending || Date.now() - started < FOCUS_COALESCE_MS) return;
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
        if (!response.ok) return;
        const body: unknown = await response.json();
        if (!disposed && pending === controller && !controller.signal.aborted) {
          const tiles = body !== null && typeof body === 'object' && 'tiles' in body ? body.tiles : null;
          setState({ path, tiles: readFeaturedTiles(tiles) });
        }
      } catch { /* Optional navigation: the permanent Daily Nine link remains. */ }
      finally {
        if (timer !== undefined) clearTimeout(timer);
        if (pending === controller) pending = null;
      }
    }
    const focus = () => { void refresh(); };
    const visible = () => { if (document.visibilityState === 'visible') focus(); };
    void refresh();
    window.addEventListener('focus', focus);
    window.addEventListener('pageshow', focus);
    document.addEventListener('visibilitychange', visible);
    return () => {
      disposed = true;
      pending?.abort();
      if (timer !== undefined) clearTimeout(timer);
      window.removeEventListener('focus', focus);
      window.removeEventListener('pageshow', focus);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [path]);
  return state?.path === path ? state.tiles : [];
}

export function FeaturedLineupStrip({ path }: { path: string }): JSX.Element {
  const tiles = useFeaturedTiles(path);
  const admitted = useContext(Context)?.current;
  const current = admitted?.path === path ? admitted : null;
  return <div className="highlighted-lineup-band">
    <div className="highlighted-lineup-inner">
      <p className="highlighted-lineup-label">Highlighted Lineups</p>
      <div className="featured-lineup-strip" role="group" aria-label="Highlighted Lineups">
        <a className="featured-lineup-tile" href="/" aria-current={current?.kind === 'today' && path === '/' ? 'page' : undefined}>
          Daily Nine
        </a>
        {tiles.map(tile => <a key={tile.puzzleId} className="featured-lineup-tile" href={tile.href}
          aria-current={current?.kind === tile.kind && current.puzzleId === tile.puzzleId
            && current.puzzleDate === tile.puzzleDate ? 'page' : undefined}>
          <span>{tile.title}</span>{tile.practice ? <small>Practice</small> : null}
        </a>)}
      </div>
    </div>
  </div>;
}
