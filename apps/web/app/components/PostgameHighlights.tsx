'use client';

import React, { useContext, useEffect, useState } from 'react';
import { getPacificDailyDateString } from '../getPacificDailyDateString';

const Enabled = React.createContext(false);
export function HighlightsProvider({ children }: { children: React.ReactNode }) {
  return <Enabled.Provider value={true}>{children}</Enabled.Provider>;
}

// Keep the archive components and their transport off the active game path.
export function PostgameHighlights({ day }: { day: string }) {
  const enabled = useContext(Enabled);
  const [content, setContent] = useState<React.JSX.Element | null>(null);
  useEffect(() => {
    if (!enabled || day !== getPacificDailyDateString()) return;
    let current = true;
    void import('../archive/DiscoverHighlights').then(({ DiscoverHighlights }) => {
      if (current) setContent(<DiscoverHighlights postgame />);
    }).catch(() => { /* optional recommendations cannot interrupt results */ });
    return () => { current = false; };
  }, [enabled, day]);
  return enabled ? content : null;
}
