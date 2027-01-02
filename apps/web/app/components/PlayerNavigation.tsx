'use client';

import { isCustomReturnPath, rememberCustomReturn } from '../customAccountReturn';
import { usePathname } from 'next/navigation';
import { useSyncExternalStore, type JSX } from 'react';
import { TodayLinks, useTodayAvailable } from './TodayLineups';
import { FeaturedLineupDropdown } from './FeaturedLineupNavigation';

type Props = { compact?: boolean; chooserAvailable: boolean; archiveAvailable: boolean; createAvailable: boolean; featuredAvailable?: boolean; accountOrigin?: string | null; customAvailable?: boolean };

// A document's origin is fixed for its lifetime. Do not read request headers in
// the root layout (which would turn static Daily pages into dynamic renders).
// The server snapshot safely retains device-local history until hydration.
function subscribeToOrigin(): () => void { return () => {}; }
function readBrowserOrigin(): string | null { return globalThis.location?.origin ?? null; }
function noBrowserOrigin(): null { return null; }

/** Shared player routes only; admin and OAuth callback routes stay untouched. */
export function PlayerNavigation({ compact = false, chooserAvailable, archiveAvailable, createAvailable, featuredAvailable = false, accountOrigin = null, customAvailable = false }: Props): JSX.Element | null {
  const path = usePathname();
  const todayAvailable = useTodayAvailable();
  const origin = useSyncExternalStore(subscribeToOrigin, readBrowserOrigin, noBrowserOrigin);
  const accountAvailable = accountOrigin !== null && origin === accountOrigin;
  const account = path === '/account' || path === '/account/creations'
    || /^\/account\/creations\/custom-lineup-v2-[0-9a-f-]{36}$/.test(path ?? '');
  const custom = isCustomReturnPath(path);
  if (!path || !(path === '/' || path === '/classic' || path === '/results'
      || path === '/archive' || path.startsWith('/archive/')
      || ((archiveAvailable || chooserAvailable) && /^\/daily\/main\/\d{4}-\d{2}-\d{2}$/.test(path))
      || path === '/daily/editions' || path.startsWith('/daily/editions/')
      || (createAvailable && path === '/create')
      || (accountAvailable && account) || (customAvailable && custom))) return null;
  const featuredOnRoute = !compact && featuredAvailable;
  const today = path === '/' || path === '/classic' || path === '/daily/editions';
  const archive = path === '/archive' || path.startsWith('/archive/');
  const official = todayAvailable && (today || path.startsWith('/daily/') || path.startsWith('/archive/original/'));
  const accountHref = accountAvailable ? '/account' : '/results';
  const accountCurrent = path === accountHref ? 'page' : account || path === '/results' ? 'location' : undefined;
  return (
    <nav className="player-navigation" aria-label="Main navigation">
      <div className={compact ? "player-navigation-inner player-navigation-compact" : featuredOnRoute ? "player-navigation-inner player-navigation-dropdown" : "player-navigation-inner"}>
        {compact ? <TodayLinks key={path} active={official} />
          : <a className="player-navigation-brand" href="/" aria-label="Initial Baseball home">IB</a>}
        {featuredOnRoute ? <FeaturedLineupDropdown key={path} path={path} /> : null}
        {!compact && !archiveAvailable && (!featuredOnRoute || chooserAvailable) && <a href={chooserAvailable ? '/daily/editions' : '/'} aria-current={today ? 'location' : undefined}>Today</a>}
        <a href="/archive" aria-current={(compact ? (custom || archive) && !official : archive) ? 'location' : undefined}>{archiveAvailable ? 'Discover' : 'Archive'}</a>
        {createAvailable ? <a href="/create" aria-current={path === '/create' ? 'page' : undefined}>Create</a> : null}
        <a href={accountHref} onClick={event => {
          if (accountAvailable && !account && !event.defaultPrevented && event.button === 0
            && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) rememberCustomReturn(path);
        }} aria-current={accountCurrent}>{compact ? 'Account' : 'My Account'}</a>
        <span id="daily-navigation-help" className="player-navigation-help" />
      </div>
    </nav>
  );
}
