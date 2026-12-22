'use client';

import { usePathname } from 'next/navigation';
import type { JSX } from 'react';
import { FeaturedLineupDropdown } from './FeaturedLineupNavigation';

type Props = { chooserAvailable: boolean; archiveAvailable: boolean; createAvailable: boolean; featuredAvailable?: boolean; accountAvailable?: boolean; customAvailable?: boolean };

/** Shared player routes only; admin and OAuth callback routes stay untouched. */
export function PlayerNavigation({ chooserAvailable, archiveAvailable, createAvailable, featuredAvailable = false, accountAvailable = false, customAvailable = false }: Props): JSX.Element | null {
  const path = usePathname();
  const account = path === '/account' || path === '/account/creations';
  const custom = typeof path === 'string' && /^\/custom\/custom-lineup-v2-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(path);
  if (!path || !(path === '/' || path === '/classic' || path === '/results'
      || path === '/archive' || path.startsWith('/archive/')
      || path === '/daily/editions' || path.startsWith('/daily/editions/')
      || (createAvailable && path === '/create')
      || (accountAvailable && account) || (customAvailable && custom))) return null;
  const featuredOnRoute = featuredAvailable && path !== '/create';
  const today = path === '/' || path === '/classic' || path === '/daily/editions';
  const archive = path === '/archive' || path.startsWith('/archive/');
  const accountHref = accountAvailable ? '/account' : '/results';
  const accountCurrent = path === accountHref ? 'page' : account || path === '/results' ? 'location' : undefined;
  return (
    <nav className="player-navigation" aria-label="Main navigation">
      <div className={featuredOnRoute ? "player-navigation-inner player-navigation-dropdown" : "player-navigation-inner"}>
        <a className="player-navigation-brand" href="/" aria-label="Initial Baseball home">IB</a>
        {featuredOnRoute ? <FeaturedLineupDropdown key={path} path={path} /> : null}
        {!archiveAvailable && (!featuredOnRoute || chooserAvailable) && <a href={chooserAvailable ? '/daily/editions' : '/'} aria-current={today ? 'location' : undefined}>Today</a>}
        <a href="/archive" aria-current={archive ? 'location' : undefined}>{archiveAvailable ? 'Discover' : 'Archive'}</a>
        {createAvailable ? <a href="/create" aria-current={path === '/create' ? 'page' : undefined}>Create</a> : null}
        <a href={accountHref} aria-current={accountCurrent}>My Account</a>
        <span id="daily-navigation-help" className="player-navigation-help" />
      </div>
    </nav>
  );
}
