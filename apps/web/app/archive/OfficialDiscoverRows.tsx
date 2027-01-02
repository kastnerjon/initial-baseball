'use client';

import React, { useEffect, useState, type JSX } from 'react';
import { scopedSignedGameStorage } from '../signedGameLocalStorage';
import { getDailyModeStorage } from '../dailyModeStorage';
import { isOriginalPrimaryPuzzleId } from '../originalPrimaryReplayIdentity';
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

export function useLocalOfficialHistory(rows: readonly OfficialDiscoverRow[], compact: boolean | 'today', guestCutoff: string | null = null,
  scope?: string, cutoff?: string | null | false) {
  const [local, setLocal] = useState<{
    history: BrowserCompletedGameHistory; saved: ReadonlySet<string>; empty: ReadonlySet<string>;
    rows: readonly OfficialDiscoverRow[]; scope: string | undefined; failed: boolean;
  } | null>(null);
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
        const history = readBrowserCompletedGameHistory(storage, compact === 'today'
          ? { identities, signedGuest: identities.some(signed) } : undefined);
        const empty = new Set<string>();
        let failed = false;
        if (scope && cutoff !== false && history.status === 'ready' && !history.unreadableRecords) {
          const finished = new Set(scope === 'guest'
            ? history.games.filter(g => g.mode === 'Daily').map(g => g.puzzleId) : []);
          const partition = scopedSignedGameStorage(storage, scope);
          for (const id of identities) {
            if (!isOriginalPrimaryPuzzleId(id.puzzleDate,id.puzzleId) || finished.has(id.puzzleId)) continue;
            const personal = isPrimarySignedCohort({ ...id, rulesetVersion: 'points-v4' }, cutoff ?? null);
            // Match playback's exact key AND legacy date fallback. Any
            // stored value, even corrupt or pending, rules the game out.
            const store = getDailyModeStorage('points-v4', personal ? partition : storage, id.puzzleId);
            try {
              if (store?.getItem('initial-baseball:daily:' + id.puzzleDate) === null) empty.add(id.puzzleId);
            } catch { failed = true; }
          }
        }
        setLocal({ rows, scope, history, empty, failed, saved: new Set([...saved, ...scoped]) });
      } catch { setLocal({ rows, scope, history: { status: 'unavailable' }, failed: true, empty: new Set(), saved: new Set() }); }
    }
    readLocal();
    globalThis.addEventListener('pageshow', readLocal);
    if (scope) globalThis.addEventListener('focus', readLocal);
    globalThis.addEventListener('storage', readLocal);
    return () => {
      globalThis.removeEventListener('pageshow', readLocal);
      globalThis.removeEventListener('focus', readLocal);
      globalThis.removeEventListener('storage', readLocal);
    };
  }, [compact, rows, guestCutoff, scope, cutoff]);

  return local && local.scope === scope && local.rows === rows ? local
    : { history: null, saved:new Set<string>(), empty:new Set<string>(), failed:false };
}

export function OfficialDiscoverRows({ display, rows, compact, metrics, dateOrder, dateSortHref, hasMore }: {
  display?: Readonly<{ today: string; earliest: string; strip?: boolean; month?: string; day?:string|undefined }> | undefined;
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
