// CI_DISPLAY_ONLY
import type { JSX } from 'react';
/** @jsxRuntime automatic */

type Props = Readonly<{ status?: 'active' | 'complete' | 'unplayed' | ''; ranked?: boolean;
  selected: 'hot' | 'all' | 'official' | 'community' | 'mine' | null }>;

export function DiscoverSources({ selected, status, ranked = false }: Props): JSX.Element {
  return (
    <nav className="discover-tabs" aria-label="Discover lineups">
      {ranked ? <a href={status ? '/archive?tab=hot&status=' + status : '/archive?tab=hot'}
        aria-current={selected === 'hot' ? 'page' : undefined}>
        <svg width="15" height="18" viewBox="0 0 16 20" aria-hidden="true" fill="#b94819">
          <path d="M7 1c1 5-5 7-5 12a6 6 0 0 0 12 0c0-3-1-5-3-7 0 2-.5 3-1.5 4C11 6 9 3 7 1Z"/>
        </svg>Hot
      </a> : <a href={status ? '/archive?tab=all&status=' + status : '/archive'} aria-current={selected === 'all' ? 'page' : undefined}>All</a>}
      <a href={status ? '/archive?tab=official&status=' + status : '/archive?tab=official'} aria-current={selected === 'official' ? 'page' : undefined}>Official</a>
      <a href={status ? '/archive?tab=community&status=' + status : '/archive?tab=community'} aria-current={selected === 'community' ? 'page' : undefined}>Community</a>
      {ranked && <a href={status ? '/archive?tab=all&status=' + status : '/archive?tab=all'} aria-current={selected === 'all' ? 'page' : undefined}>All</a>}
      {selected === 'mine' && <a href={status ? '/archive?tab=mine&status=' + status : '/archive?tab=mine'} aria-current="page">My creations</a>}
    </nav>
  );
}
