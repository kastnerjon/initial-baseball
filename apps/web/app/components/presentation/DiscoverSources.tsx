// CI_DISPLAY_ONLY
import type { JSX } from 'react';
/** @jsxRuntime automatic */

type Props = Readonly<{ selected: 'all' | 'official' | 'community' | 'mine' | null }>;

export function DiscoverSources({ selected }: Props): JSX.Element {
  return (
    <nav className="discover-tabs" aria-label="Discover lineups">
      <a href="/archive?tab=all" aria-current={selected === 'all' ? 'page' : undefined}>All lineups</a>
      <a href="/archive" aria-current={selected === 'official' ? 'page' : undefined}>Official</a>
      <a href="/archive?tab=community" aria-current={selected === 'community' ? 'page' : undefined}>Community</a>
      <a href="/archive?tab=mine" aria-current={selected === 'mine' ? 'page' : undefined}>My creations</a>
    </nav>
  );
}
