import React from 'react';

export function DiscoverSources({ selected }: { selected: 'official' | 'community' | 'mine' | null }) {
  return <nav className="discover-tabs" aria-label="Discover lineups">
    <a href="/archive" aria-current={selected === 'official' ? 'page' : undefined}>Official</a>
    <a href="/archive?tab=community" aria-current={selected === 'community' ? 'page' : undefined}>Community</a>
    <a href="/archive?tab=mine" aria-current={selected === 'mine' ? 'page' : undefined}>My creations</a>
  </nav>;
}
