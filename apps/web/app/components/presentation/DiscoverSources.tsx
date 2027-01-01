// CI_DISPLAY_ONLY
import type { JSX } from 'react';
/** @jsxRuntime automatic */

type Props = Readonly<{ status?: 'active' | 'complete' | 'unplayed' | ''; selected: 'all' | 'official' | 'community' | 'mine' | null }>;

export function DiscoverSources({ selected, status }: Props): JSX.Element {
  return (
    <nav className="discover-tabs" aria-label="Discover lineups">
      <a href={status ? '/archive?tab=all&status=' + status : '/archive'} aria-current={selected === 'all' ? 'page' : undefined}>All</a>
      <a href={status ? '/archive?tab=official&status=' + status : '/archive?tab=official'} aria-current={selected === 'official' ? 'page' : undefined}>Official</a>
      <a href={status ? '/archive?tab=community&status=' + status : '/archive?tab=community'} aria-current={selected === 'community' ? 'page' : undefined}>Community</a>
      {selected === 'mine' && <a href={status ? '/archive?tab=mine&status=' + status : '/archive?tab=mine'} aria-current="page">My creations</a>}
    </nav>
  );
}
