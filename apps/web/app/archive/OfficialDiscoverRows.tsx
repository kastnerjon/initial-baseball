'use client';

import React, { useEffect, useState, type JSX } from 'react';
import { readBrowserCompletedGameHistory, type BrowserCompletedGameHistory } from '../browserCompletedGameHistory';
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
  if (history?.status === 'ready' && history.games.some(game => game.mode === 'Daily'
    && game.rulesetVersion === 'points-v4' && game.puzzleId === id.puzzleId
    && game.puzzleDate === id.puzzleDate && game.puzzleNumber === id.puzzleNumber)) return 'Results';
  if (saved.has(id.puzzleId)) return 'Resume';
  // Play is an action, not a declaration that there is no remote progress.
  return 'Play';
}

const fullDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function OfficialDiscoverRows({ rows, compact }: {
  rows: readonly OfficialDiscoverRow[]; compact: boolean;
}): JSX.Element {
  const [local, setLocal] = useState<{ history: BrowserCompletedGameHistory | null; saved: ReadonlySet<string> }>({
    history: null, saved: new Set(),
  });
  useEffect(() => {
    if (!compact) return;
    function readLocal() {
      try {
        const storage = globalThis.localStorage;
        setLocal({ history: readBrowserCompletedGameHistory(storage),
          saved: readBrowserExactSavedProgress(storage, rows.flatMap(row => row.identity ? [row.identity] : [])) });
      } catch { setLocal({ history: null, saved: new Set() }); }
    }
    readLocal();
    globalThis.addEventListener('pageshow', readLocal);
    globalThis.addEventListener('storage', readLocal);
    return () => {
      globalThis.removeEventListener('pageshow', readLocal);
      globalThis.removeEventListener('storage', readLocal);
    };
  }, [compact, rows]);

  return <ul className="scorebook-list" aria-label="Playable official lineups">
    {rows.map(row => {
      const label = fullDate.format(new Date(row.date + 'T00:00:00Z'));
      const date = compact ? Number(row.date.slice(5, 7)) + '/' + Number(row.date.slice(8, 10)) : label;
      const status = compact ? officialDiscoverStatus(row, local.history, local.saved) : row.status;
      return <li key={row.href}>
        <a className="scorebook-row scorebook-archive-grid" href={status === 'Results' && row.identity ? dailyResultPath(row.identity) : row.href}>
          <time className="scorebook-date" dateTime={row.date} title={label} aria-label={label}>{date}</time>
          <span className="scorebook-name"><strong title={row.title}>{row.title}</strong></span>
          <span className="scorebook-status" title={compact ? (row.status === 'Practice · no competitive score'
            ? row.status : status === 'Play' ? 'Play or resume' : undefined) : undefined}>{status}</span>
          <span aria-hidden="true">›</span>
        </a>
      </li>;
    })}
  </ul>;
}
