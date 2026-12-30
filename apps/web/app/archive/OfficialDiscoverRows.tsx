'use client';

import React, { useEffect, useState, type JSX } from 'react';
import { scopedSignedGameStorage } from '../signedGameLocalStorage';
import { isPrimarySignedCohort } from '../primarySignedCohort';
import { readBrowserCompletedGameHistory, type BrowserCompletedGameHistory } from '../browserCompletedGameHistory';
import { DiscoverScoreTable, exactDiscoverGame } from './DiscoverScoreTable';
import type { DiscoverMetrics } from './discoverTableModel';
import { dailyResultPath } from '../dailyResultNavigation';
import { readBrowserExactSavedProgress, type ExactSavedProgressIdentity } from './browserArchiveSavedProgress';

export type OfficialDiscoverRow = Readonly<{
  date: string; title: string; href: string; status: string; identity?: ExactSavedProgressIdentity;
}>;

export function officialDiscoverStatus(row: OfficialDiscoverRow, history: BrowserCompletedGameHistory | null,
  saved: ReadonlySet<string>): string {
  if (row.status === 'Practice · no competitive score') return 'Practice';
  const id = row.identity;
  if (!id) return 'Play';
  if (exactDiscoverGame(row, history)) return 'Results';
  if (saved.has(id.puzzleId)) return 'Resume';
  // Play is an action, not a declaration that there is no remote progress.
  return 'Play';
}

const fullDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function useLocalOfficialHistory(rows: readonly OfficialDiscoverRow[], compact: boolean, guestCutoff: string | null = null) {
  const [local, setLocal] = useState<{ history: BrowserCompletedGameHistory | null; saved: ReadonlySet<string> }>({
    history: null, saved: new Set(),
  });
  useEffect(() => {
    if (!compact) return;
    function readLocal() {
      try {
        const storage = globalThis.localStorage;
        const identities = rows.flatMap(row => row.identity ? [row.identity] : []);
        const signed = (id:ExactSavedProgressIdentity) =>
          isPrimarySignedCohort({ ...id, rulesetVersion:'points-v4' },guestCutoff);
        const saved = readBrowserExactSavedProgress(storage, identities.filter(id => !signed(id)));
        const scoped = guestCutoff ? readBrowserExactSavedProgress(scopedSignedGameStorage(storage,'guest'),
          identities.filter(signed)) : [];
        setLocal({ history: readBrowserCompletedGameHistory(storage), saved: new Set([...saved, ...scoped]) });
      } catch { setLocal({ history: { status: 'unavailable' }, saved: new Set() }); }
    }
    readLocal();
    globalThis.addEventListener('pageshow', readLocal);
    globalThis.addEventListener('storage', readLocal);
    return () => {
      globalThis.removeEventListener('pageshow', readLocal);
      globalThis.removeEventListener('storage', readLocal);
    };
  }, [compact, rows, guestCutoff]);

  return local;
}

export function OfficialDiscoverRows({ display, rows, compact, metrics, dateOrder, dateSortHref, hasMore }: {
  display?: Readonly<{ today: string; earliest: string; strip?: boolean; month?: string }> | undefined;
  rows: readonly OfficialDiscoverRow[]; compact: boolean;
  metrics?: Readonly<Record<string, DiscoverMetrics>> | undefined; dateOrder?: 'newest' | 'oldest' | undefined;
  dateSortHref?: string | undefined; hasMore?: boolean | undefined;
}): JSX.Element {
  const local = useLocalOfficialHistory(rows, compact);
  if (compact) return <DiscoverScoreTable display={display} rows={rows} history={local.history} saved={local.saved}
    metrics={metrics} dateOrder={dateOrder} dateSortHref={dateSortHref} hasMore={hasMore} />;

  return <ul className="scorebook-list" aria-label="Playable official lineups">
    {rows.map(row => {
      const label = fullDate.format(new Date(row.date + 'T00:00:00Z'));
      const date = label;
      const status = row.status;
      return <li key={row.href}>
        <a className="scorebook-row scorebook-archive-grid" href={status === 'Results' && row.identity ? dailyResultPath(row.identity) : row.href}>
          <time className="scorebook-date" dateTime={row.date} title={label} aria-label={label}>{date}</time>
          <span className="scorebook-name"><strong title={row.title}>{row.title}</strong></span>
          <span className="scorebook-status">{status}</span>
          <span aria-hidden="true">›</span>
        </a>
      </li>;
    })}
  </ul>;
}
