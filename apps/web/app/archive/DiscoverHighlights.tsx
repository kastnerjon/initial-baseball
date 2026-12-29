'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getPacificDailyDateString } from '../getPacificDailyDateString';
import type { Highlights } from '../serverDiscoverHighlights';
import { LineupRow } from '../components/presentation/LineupRow';
import { LineupReport } from './CommunityDiscover';
import { useDiscoverGames } from './DiscoverResults';
import { officialDiscoverStatus, useLocalOfficialHistory, type OfficialDiscoverRow } from './OfficialDiscoverRows';
import { dailyResultPath } from '../dailyResultNavigation';
import { lineupInitials, playCount } from '../lineupIdentity';

const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function Picks({ data }: { data: Highlights }) {
  const { games, custom } = useDiscoverGames();
  const official = useMemo(() => data.items.flatMap((item): OfficialDiscoverRow[] => {
    if ('creator' in item) return [];
    const { puzzleId, puzzleDate, puzzleNumber } = item;
    return [{ title: item.title, date: puzzleDate, identity: { puzzleId, puzzleDate, puzzleNumber },
      href: '/daily/editions/' + encodeURIComponent(puzzleId) + '?date=' + puzzleDate, status: 'Scored play' }];
  }), [data]);
  const local = useLocalOfficialHistory(official, official.length > 0);
  return <ul role="list" className="lineup-list" aria-label={data.kind === 'hot' ? 'Hot lineups' : 'Recent lineups'}>
    {data.items.map((item, i) => {
      const id = item.puzzleId;
      const community = 'creator' in item;
      const day = community ? null : item.puzzleDate;
      const hint = games.find(game => game.id === id && game.date === day);
      const row = official.find(r => r.identity?.puzzleId === id);
      const status = row ? officialDiscoverStatus(row, local.history, local.saved)
        : custom?.includes(id) ? 'Results' : 'Play';
      const action = status === 'Results' || hint?.state === 'complete' ? 'Results'
        : status === 'Resume' || hint?.state === 'active' ? 'Resume' : 'Play';
      const href = row ? status === 'Results' && row.identity ? dailyResultPath(row.identity) : row.href
        : '/custom/' + encodeURIComponent(id);
      const summary = item.plays !== null ? playCount(item.plays) : date.format(Date.parse(
        community ? item.publishedAt : item.puzzleDate));
      return <li key={id}>
        <LineupRow title={item.title} href={href} action={action}
          badge={item.plays === null ? lineupInitials(item.title) : '#' + (i + 1)} difficulty={null}
          summary={community ? summary : 'Official · ' + summary}
          byline={community ? { name: item.creator, href: '/archive?tab=community&creator=' + encodeURIComponent(item.creatorKey) } : undefined} />
        {community && <LineupReport item={item} />}
      </li>;
    })}
  </ul>;
}

// A single public read when visible. Discard withdrawn metadata on tab or bfcache return.
export function DiscoverHighlights({ postgameDay }: { postgameDay?: string }) {
  const root = useRef<HTMLElement>(null);
  const [data, setData] = useState<Highlights | null | 'error'>(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let pending: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let visible = !postgameDay || typeof IntersectionObserver === 'undefined';
    let attemptState: 'idle' | 'started' | 'failed' = 'idle';
    let disposed = false;
    function fail() {
      attemptState = 'failed';
      setData('error');
    }
    function clear() {
      clearTimeout(timer);
      pending?.abort();
      pending = undefined;
      attemptState = 'idle';
      setData(null);
    }
    function suspend() {
      // Drop stale listings and abort in-flight reads. Only Try again resets a failure.
      if (attemptState !== 'failed') clear();
    }
    function load() {
      if (disposed || !visible || attemptState !== 'idle' || document.visibilityState === 'hidden') return;
      if (postgameDay && postgameDay !== getPacificDailyDateString()) return;
      // Re-entering the viewport must not retry a failed or timed-out request.
      attemptState = 'started';
      const controller = new AbortController();
      pending = controller;
      const { signal } = controller;
      timer = setTimeout(() => { controller.abort(); pending = undefined; fail(); }, 5000);
      queueMicrotask(async () => {
        if (signal.aborted) return;
        try {
          const response = await fetch('/api/community?view=highlights', { cache: 'no-store', credentials: 'omit', redirect: 'error', signal });
          if (!response.ok) throw new Error();
          const value: Highlights = await response.json();
          if (!Array.isArray(value?.items) || value.items.length > 3) throw new Error();
          if (!signal.aborted) setData(value);
        } catch { if (!signal.aborted) fail(); }
        finally { if (pending === controller) { clearTimeout(timer); pending = undefined; } }
      });
    }
    const observer = visible ? null : new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      load();
    }, { rootMargin: '100px' });
    if (root.current) observer?.observe(root.current);
    function restore(event: PageTransitionEvent) {
      if (event.persisted) load();
    }
    function visibility() { if (document.visibilityState === 'hidden') suspend(); else load(); }
    load();
    window.addEventListener('pagehide', suspend);
    window.addEventListener('pageshow', restore);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      disposed = true;
      observer?.disconnect();
      window.removeEventListener('pagehide', suspend);
      window.removeEventListener('pageshow', restore);
      document.removeEventListener('visibilitychange', visibility);
      clear();
    };
  }, [attempt, postgameDay]);
  const result = data && data !== 'error' ? data : null;
  const hot = result?.kind === 'hot';
  return <section className="discover-highlights" ref={root} aria-label="Lineup recommendations">
    <div className="daily-dates-heading">
      <h2>{hot ? <><svg width="19" height="21" viewBox="0 0 24 24" fill="#b54d24" aria-hidden="true">
        <path fillRule="evenodd" d="M12 1C13 7 7 8 8 14c-2-1-2-3-2-5C-1 19 8 23 12 23c6 0 9-5 9-10C21 10 17 4 12 1Zm0 10c0 3-4 5-3 8s6 3 7-1c0-2-2-6-4-7Z" />
      </svg> Hot lineups</> : result ? 'Recent lineups' : 'More lineups'}</h2>
      {postgameDay ? <a href="/archive">Discover ›</a> : <a href="/archive?tab=all">Browse all ›</a>}
    </div>
    {result && result.items.length > 0 && <>
      <p>{hot ? 'Most plays in the last 24 hours · Updated hourly' : 'Newest from Initial Baseball and the community'}</p>
      <Picks data={result} />
    </>}
    {result?.items.length === 0 && <p>No other lineups yet.</p>}
    {data === 'error' && <p role="status">Lineups unavailable. <button type="button" className="discover-reset"
      onClick={() => retry(n => n + 1)}>Try again</button></p>}
  </section>;
}
