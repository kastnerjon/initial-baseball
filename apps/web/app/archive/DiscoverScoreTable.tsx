'use client';

import { formatDailyNinePercentileOrdinal } from '../formatDailyNinePercentileOrdinal';
import { LineupRow } from '../components/presentation/LineupRow';
import { lineupInitials, playCount } from '../lineupIdentity';
import { useGameLibrary } from '../useGameLibrary';
import React, { useEffect, useState, type JSX } from 'react';
import { getDailyNineInclusiveFinishPercentile } from '@initial-baseball/daily/comparison';
import { createBrowserDailyNineComparisonClient } from '../dailyNineComparisonClient';
import type { BrowserCompletedGame, BrowserCompletedGameHistory } from '../browserCompletedGameHistory';
import { dailyResultPath } from '../dailyResultNavigation';
import { compareDiscoverRows, discoverDifficulty, nextDiscoverSort, type DiscoverColumn,
  type DiscoverMetrics, type DiscoverSort, type DiscoverSortRow } from './discoverTableModel';
import type { OfficialDiscoverRow } from './OfficialDiscoverRows';

const SORTS: readonly [DiscoverColumn, string][] = [
  ['date', 'Date'], ['title', 'Lineup'], ['plays', 'Plays'], ['average', 'Avg Score'],
  ['difficulty', 'Difficulty'], ['result', 'Your Result'], ['percentile', 'Percentile'],
];
const fullDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function exactDiscoverGame(row: OfficialDiscoverRow, history: BrowserCompletedGameHistory | null): BrowserCompletedGame | undefined {
  const id = row.identity;
  return id && history?.status === 'ready' ? history.games.find(game => game.mode === 'Daily'
    && game.rulesetVersion === 'points-v4' && game.puzzleId === id.puzzleId
    && game.puzzleDate === id.puzzleDate && game.puzzleNumber === id.puzzleNumber) : undefined;
}

function usePercentiles(rows: readonly OfficialDiscoverRow[], history: BrowserCompletedGameHistory | null) {
  const [values, setValues] = useState<Readonly<Record<string, number>>>({});
  useEffect(() => {
    const controller = new AbortController();
    const client = createBrowserDailyNineComparisonClient();
    setValues({});
    const completed = rows.flatMap(row => {
      const game = exactDiscoverGame(row, history);
      if (!game || game.submissionStatus !== 'submitted') return [];
      // Primary exclusions require the original acknowledged submission ID.
      if (!game.puzzleId.startsWith('daily-ed-v1-') && !game.comparisonResultId) return [];
      return [game];
    });
    let index = 0;
    void Promise.all(Array.from({ length: Math.min(4, completed.length) }, async () => {
      while (!controller.signal.aborted && index < completed.length) {
        const game = completed[index++]!;
        if (game.puzzleNumber === null) continue;
        try {
          const { comparison } = await client.readCompleted({ kind: 'completed', puzzleId: game.puzzleId,
            puzzleDate: game.puzzleDate, puzzleNumber: game.puzzleNumber, rulesetVersion: 'points-v4',
            ...(game.comparisonResultId ? { excludedResultId: game.comparisonResultId } : {}) }, controller.signal);
          const percentile = getDailyNineInclusiveFinishPercentile(comparison, game.score);
          if (!controller.signal.aborted && percentile !== null) {
            setValues(previous => ({ ...previous, [game.key]: Math.round(percentile * 100) }));
          }
        } catch { /* No peer comparison or unavailable authorized result. */ }
      }
    }));
    return () => controller.abort();
  }, [rows, history]);
  return values;
}

export function DiscoverScoreTable({ rows, history, saved, metrics = {}, dateOrder = 'newest', dateSortHref, hasMore = false }: {
  rows: readonly OfficialDiscoverRow[]; history: BrowserCompletedGameHistory | null; saved: ReadonlySet<string>;
  metrics?: Readonly<Record<string, DiscoverMetrics>> | undefined; dateOrder?: 'newest' | 'oldest' | undefined;
  dateSortHref?: string | undefined; hasMore?: boolean | undefined;
}): JSX.Element {
  const [sort, setSort] = useState<DiscoverSort>({ column: 'date', ascending: dateOrder === 'oldest' });
  useEffect(() => setSort({ column: 'date', ascending: dateOrder === 'oldest' }), [dateOrder, rows]);
  const games = useGameLibrary(true);
  const percentiles = usePercentiles(rows, history);
  const records = rows.map(row => {
    const game = exactDiscoverGame(row, history);
    const stats = row.identity ? metrics[row.identity.puzzleId] : undefined;
    const average = stats?.average ?? null;
    const difficulty = discoverDifficulty(average);
    const data: DiscoverSortRow = { date: row.date, title: row.title, plays: stats?.plays ?? null, average,
      difficulty, result: game?.score ?? null, percentile: game ? percentiles[game.key] ?? null : null };
    return { row, game, data, difficulty };
  }).sort((a, b) => compareDiscoverRows(a.data, b.data, sort));
  return <>
    <div className="lineup-order">
      <label className="discover-sort">
        {hasMore ? 'Order this page' : 'Order by'}
        <select value={sort.column} onChange={event => {
          const column = event.target.value as DiscoverColumn;
          setSort(column === 'date' ? { column, ascending: dateOrder === 'oldest' } : nextDiscoverSort(sort, column));
        }}>
          {SORTS.map(([column, title]) => <option key={column} value={column}>{title}</option>)}
        </select>
      </label>
      {sort.column === 'date' && dateSortHref
        ? <a href={dateSortHref} aria-label={sort.ascending ? 'Show newest first' : 'Show oldest first'}>{sort.ascending ? '↑' : '↓'}</a>
        : <button type="button" aria-label={sort.ascending ? 'Sort descending' : 'Sort ascending'}
            onClick={() => setSort(nextDiscoverSort(sort, sort.column))}>{sort.ascending ? '↑' : '↓'}</button>}
    </div>
    <span className="sr-only" role="status">{sort.ascending ? 'Ascending. ' : 'Descending. '}
      {hasMore && sort.column !== 'date' && 'Sorted on this page.'}</span>
    <ul role="list" className="lineup-list" aria-label="Playable official lineups">
      {records.map(({ row, game, data, difficulty }) => {
        const label = fullDate.format(new Date(row.date + 'T00:00:00Z'));
        const hint = row.identity && games.find(item => item.id === row.identity?.puzzleId && item.date === row.date);
        const practice = row.status === 'Practice · no competitive score';
        const active = hint?.state === 'active';
        const result = game || hint?.state === 'complete';
        const resume = active || (row.identity && saved.has(row.identity.puzzleId));
        const action = practice ? 'Practice' : result ? 'Results' : resume ? 'Resume' : 'Play';
        const href = !practice && game && row.identity ? dailyResultPath(row.identity) : row.href;
        const summary = [label, typeof data.plays === 'number' ? playCount(data.plays) : null, difficulty ?? 'Unrated'];
        const score = game ? game.score + ' pts' + (typeof data.percentile === 'number'
          ? ' · ' + formatDailyNinePercentileOrdinal(data.percentile) + ' percentile' : '') : '';
        return <li key={row.href}>
          <LineupRow title={row.title} href={href} badge={row.status === 'Play / resume'
            ? String(Number(row.date.slice(8))) : lineupInitials(row.title)}
            difficulty={difficulty} summary={summary.filter(Boolean).join(' · ')} action={action}
            detail={practice ? row.status : result ? score : active ? 'At bat ' + hint.at + ' of ' + hint.total : ''} />
        </li>;
      })}
    </ul>
  </>;
}
