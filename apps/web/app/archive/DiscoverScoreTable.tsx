'use client';

import { action } from '../gameLibrary';
import { useGameLibrary } from '../useGameLibrary';
import React, { useEffect, useState, type JSX } from 'react';
import { getDailyNineInclusiveFinishPercentile } from '@initial-baseball/daily/comparison';
import { createBrowserDailyNineComparisonClient } from '../dailyNineComparisonClient';
import type { BrowserCompletedGame, BrowserCompletedGameHistory } from '../browserCompletedGameHistory';
import { dailyResultPath } from '../dailyResultNavigation';
import { compareDiscoverRows, discoverDifficulty, nextDiscoverSort, type DiscoverColumn,
  type DiscoverMetrics, type DiscoverSort, type DiscoverSortRow } from './discoverTableModel';
import type { OfficialDiscoverRow } from './OfficialDiscoverRows';

const HEADERS: readonly [DiscoverColumn, string][] = [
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
    const data: DiscoverSortRow = { date: row.date, title: row.title, plays: stats?.plays ?? null, average,
      difficulty: discoverDifficulty(average), result: game?.score ?? null, percentile: game ? percentiles[game.key] ?? null : null };
    return { row, game, data };
  }).sort((a, b) => compareDiscoverRows(a.data, b.data, sort));
  return <>
    {hasMore && sort.column !== 'date' && <p className="discover-sort-note" role="status">Sorted on this page.</p>}
    <p className="discover-swipe">Swipe for more stats →</p>
    <div className="discover-table-scroll" tabIndex={0} role="region" aria-label="Official lineup scores, scroll horizontally if needed">
      <table className="discover-score-table" aria-label="Playable official lineups">
        <thead><tr>{HEADERS.map(([column, title]) => <th key={column} scope="col"
          aria-sort={sort.column === column ? sort.ascending ? 'ascending' : 'descending' : undefined}>
          {column === 'date' && dateSortHref
            ? <a href={dateSortHref}>{title}<span aria-hidden="true">{sort.column !== 'date' ? '↕︎' : dateOrder === 'oldest' ? '↑' : '↓'}</span></a>
            : <button type="button" onClick={() => setSort(previous => nextDiscoverSort(previous, column))}>
              {title}<span aria-hidden="true">{sort.column === column ? sort.ascending ? '↑' : '↓' : '↕︎'}</span>
            </button>}
        </th>)}</tr></thead>
        <tbody>{records.map(({ row, game, data }) => {
          const label = fullDate.format(new Date(row.date + 'T00:00:00Z'));
          const hint = row.identity && games.find(item=>item.id===row.identity?.puzzleId && item.date===row.date);
          const result = game ? String(game.score) : row.status === 'Practice · no competitive score' ? 'Practice'
            : hint ? action(hint) : row.identity && saved.has(row.identity.puzzleId) ? 'Resume' : 'Play';
          const href = game && row.identity ? dailyResultPath(row.identity) : row.href;
          return <tr key={row.href}>
            <td><time dateTime={row.date} title={label} aria-label={label}>{Number(row.date.slice(5, 7))}/{Number(row.date.slice(8, 10))}</time></td>
            <td><a className="discover-lineup-title" href={href} title={row.title}>{row.title}</a></td>
            <td>{typeof data.plays === 'number' ? data.plays.toLocaleString('en-US') : 'N/A'}</td>
            <td>{typeof data.average === 'number' ? data.average.toFixed(1) : 'N/A'}</td>
            <td>{data.difficulty ? <span className="discover-difficulty" data-difficulty={data.difficulty}>{data.difficulty}</span> : 'N/A'}</td>
            <td><a className="discover-result-link" data-result={game ? 'score' : result==='View Results'?'score':result.toLowerCase()} href={href}
              aria-label={game ? 'View result for ' + row.title + ': ' + result : result + ' ' + row.title}
              title={result === 'Practice' ? row.status : undefined}>{result}</a></td>
            <td>{typeof data.percentile === 'number' ? data.percentile + '%' : '—'}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </>;
}
