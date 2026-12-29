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
  const [content, setContent] = useState<{ day: string; section: React.JSX.Element } | null>(null);
  useEffect(() => {
    if (!enabled || day !== getPacificDailyDateString()) return;
    // A completed scorecard can stay mounted across the Pacific date change.
    // Check which UTC hour is midnight on the next date, including DST changes.
    const seven = Date.parse(day + 'T07:00:00Z') + 86400000;
    const midnight = getPacificDailyDateString(new Date(seven)) === day ? seven + 3600000 : seven;
    let current = true;
    function expire() {
      current = false;
      setContent(null);
    }
    function restored() { if (Date.now() >= midnight) expire(); }
    const timer = setTimeout(expire, midnight - Date.now());
    window.addEventListener('pageshow', restored);
    document.addEventListener('visibilitychange', restored);
    void import('../archive/DiscoverHighlights').then(({ DiscoverHighlights }) => {
      if (current && Date.now() < midnight) setContent({ day, section: <DiscoverHighlights postgameDay={day} /> });
    }).catch(() => { /* optional recommendations cannot interrupt results */ });
    return () => {
      current = false;
      clearTimeout(timer);
      window.removeEventListener('pageshow', restored);
      document.removeEventListener('visibilitychange', restored);
    };
  }, [enabled, day]);
  return enabled && content?.day === day ? content.section : null;
}
