'use client';

import { usePathname } from 'next/navigation';
import type { JSX } from 'react';

type Props = { chooserAvailable: boolean; archiveAvailable: boolean; createAvailable: boolean };

/** Only public player routes; admin, auth and private challenge URLs stay untouched. */
export function PlayerNavigation({ chooserAvailable, archiveAvailable, createAvailable }: Props): JSX.Element | null {
  const path = usePathname();
  if (!path || !(path === '/' || path === '/classic' || path === '/results'
      || path === '/archive' || path.startsWith('/archive/')
      || path === '/daily/editions' || path.startsWith('/daily/editions/')
      || (createAvailable && path === '/create'))) return null;
  const today = path === '/' || path === '/classic' || path === '/daily/editions';
  const archive = path === '/archive' || path.startsWith('/archive/');
  return (
    <nav className="player-navigation" aria-label="Main navigation">
      <div className="player-navigation-inner">
        <a className="player-navigation-brand" href="/" aria-label="Initial Baseball home">IB</a>
        {!archiveAvailable && <a href={chooserAvailable ? '/daily/editions' : '/'} aria-current={today ? 'location' : undefined}>Today</a>}
        <a href="/archive" aria-current={archive ? 'location' : undefined}>{archiveAvailable ? 'Discover' : 'Archive'}</a>
        {createAvailable ? <a href="/create" aria-current={path === '/create' ? 'page' : undefined}>Create</a> : null}
        <a href="/results" aria-current={path === '/results' ? 'page' : undefined}>My Baseball</a>
      </div>
    </nav>
  );
}
