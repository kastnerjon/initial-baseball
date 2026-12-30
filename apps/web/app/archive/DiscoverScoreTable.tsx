'use client';

import { formatDailyNinePercentileOrdinal } from '../formatDailyNinePercentileOrdinal';
import { MAIN_LINEUP_TITLE } from '../officialLineupDisplay';
import { LineupRow } from '../components/presentation/LineupRow';
import { lineupInitials, playCount } from '../lineupIdentity';
import { useDiscoverGames } from './DiscoverResults';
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

type AllowLocal = ReturnType<typeof useDiscoverGames>['allowLocal'];

function usePercentiles(rows: readonly OfficialDiscoverRow[], history: BrowserCompletedGameHistory | null, allowLocal: AllowLocal) {
  const [values, setValues] = useState<Readonly<Record<string, number>>>({});
  const update = React.useRef<((allowed: AllowLocal) => void) | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const client = createBrowserDailyNineComparisonClient();
    setValues({});
    const pending = rows.flatMap(row => {
      const game = exactDiscoverGame(row, history);
      if (!game || game.submissionStatus !== 'submitted') return [];
      // Primary exclusions require the original acknowledged submission ID.
      if (!game.puzzleId.startsWith('daily-ed-v1-') && !game.comparisonResultId) return [];
      return [{ game, identity: row.identity }];
    });
    // Keep the same four slots and remove each game once. Rechecking Auth
    // changes which reads can start, without replaying the rest of the list.
    let allowed: AllowLocal = () => false;
    let active = 0;
    function pump() {
      while (!controller.signal.aborted && active < 4) {
        const i = pending.findIndex(item => allowed(item.identity));
        if (i < 0) return;
        active++;
        void compare(pending.splice(i, 1)[0]!.game).finally(() => { active--; pump(); });
      }
    }
    async function compare(game: BrowserCompletedGame) {
      if (game.puzzleNumber === null) return;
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
    update.current = next => { allowed = next; queueMicrotask(pump); };
    return () => { update.current = null; controller.abort(); };
  }, [rows, history]);
  useEffect(() => { update.current?.(allowLocal); }, [rows, history, allowLocal]);
  return values;
}

export function DiscoverScoreTable({ display, rows, history, saved, metrics = {}, dateOrder = 'newest', dateSortHref, hasMore = false }: {
  display?: Readonly<{ today: string; earliest: string; strip?: boolean; month?: string }> | undefined;
  rows: readonly OfficialDiscoverRow[]; history: BrowserCompletedGameHistory | null; saved: ReadonlySet<string>;
  metrics?: Readonly<Record<string, DiscoverMetrics>> | undefined; dateOrder?: 'newest' | 'oldest' | undefined;
  dateSortHref?: string | undefined; hasMore?: boolean | undefined;
}): JSX.Element {
  const [sort, setSort] = useState<DiscoverSort>({ column: 'date', ascending: dateOrder === 'oldest' });
  useEffect(() => setSort({ column: 'date', ascending: dateOrder === 'oldest' }), [dateOrder, rows]);
  const { games, allowLocal, completed } = useDiscoverGames();
  const visible = React.useMemo(() => display
    ? rows.filter(row => row.status !== 'Play / resume') : rows, [rows, display]);
  const percentiles = usePercentiles(visible, history, allowLocal);
  const records = rows.map(row => {
    const local = allowLocal(row.identity);
    const game = local ? exactDiscoverGame(row, history) : undefined;
    const verified = completed(row.identity);
    const stats = row.identity ? metrics[row.identity.puzzleId] : undefined;
    const average = stats?.average ?? null;
    const difficulty = discoverDifficulty(average);
    const data: DiscoverSortRow = { date: row.date, title: row.title, plays: stats?.plays ?? null, average,
      difficulty, result: game?.score ?? null, percentile: game ? percentiles[game.key] ?? null : null };
    const label = fullDate.format(new Date(row.date + 'T00:00:00Z'));
    const hint = row.identity && games.find(item => item.id === row.identity?.puzzleId && item.date === row.date);
    const practice = row.status === 'Practice · no competitive score';
    const active = hint?.state === 'active';
    const result = verified || game || hint?.state === 'complete';
    const resume = active || (local && row.identity && saved.has(row.identity.puzzleId));
    const action = practice ? 'Practice' : result ? 'Results' : resume ? 'Resume' : 'Play';
    const href = !practice && (verified || game) && row.identity ? dailyResultPath(row.identity) : row.href;
    const summary = [label, typeof data.plays === 'number' ? playCount(data.plays) : null, stats ? difficulty ?? 'Unrated' : 'Stats unavailable'];
    const score = game ? game.score + ' pts' + (typeof data.percentile === 'number'
      ? ' · ' + formatDailyNinePercentileOrdinal(data.percentile) + ' percentile' : '') : '';
    return { row, data, difficulty, action, href, summary: summary.filter(Boolean).join(' · '),
      detail: practice ? row.status : result ? score : active ? 'At bat ' + hint.at + ' of ' + hint.total : '',
      daily: row.status === 'Play / resume' };

  }).sort((a, b) => compareDiscoverRows(a.data, b.data, sort));
  const list = display ? records.filter(item => !item.daily) : records;
  const dates = display && <DailyDates key={display.month ?? 'recent'} today={display.today} earliest={display.earliest} month={display.month}
    days={records.filter(item => item.daily).map(item => ({
      date: item.row.date, href: item.href, action: item.action, difficulty: item.difficulty,
      summary: item.summary, detail: item.detail,
    }))} />;
  if (display?.month || display?.strip) return <>{dates}</>;
  return <>
    {display ? <>
      {dates}
      <div className="daily-dates-heading"><h2>More lineups</h2><a href="/archive?sort=newest">See all ›</a></div>
      {!list.length && <p>No recent official previews.</p>}
    </> : <>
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
      {(sort.column !== 'date' || !dateSortHref) && <button type="button" aria-label={sort.ascending ? 'Sort descending' : 'Sort ascending'}
            onClick={() => setSort(nextDiscoverSort(sort, sort.column))}>{sort.ascending ? '↑' : '↓'}</button>}
    </div>
    <span className="sr-only" role="status">{sort.ascending ? 'Ascending. ' : 'Descending. '}
      {hasMore && sort.column !== 'date' && 'Sorted on this page.'}</span>
    </>}
    <ul role="list" className="lineup-list" aria-label="Playable official lineups">
      {list.map(({ row, action, href, summary, detail, difficulty }) => {
        return <li key={row.href}>
          <LineupRow title={row.title} href={href} badge={row.status === 'Play / resume'
            ? String(Number(row.date.slice(8))) : lineupInitials(row.title)}
            difficulty={difficulty} summary={summary} action={action} detail={detail} />
        </li>;
      })}
    </ul>
  </>;
}

type Day = Readonly<{
  date: string; href: string; action: string; difficulty: string | null;
  summary: string; detail: string;
}>;
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortMonth = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
const monthPath = (month: string) => '/archive?month=' + month;
function legend() {
  return <span className="daily-dates-legend">{['Easy','Medium','Hard','Unrated'].map(level =>
    <span key={level}><i data-difficulty={level} />{level}</span>)}</span>;
}

export function DailyDates({ days, today, month, earliest }: {
  days: readonly Day[]; today: string; month: string | undefined; earliest: string;
}): JSX.Element {
  const [selection, select] = useState<string | null>(null);
  const current = today.slice(0,7);
  if (!month) return <>
    <div className="daily-dates-heading">
      <h2>Daily Nine</h2>
      <strong>{monthLabel.format(Date.parse(today))}</strong>
    </div>
    <div className="daily-strip" role="group" aria-label="Recent Daily Nine games">
      {days.map(day => <a key={day.date} aria-current={day.date === today ? 'date' : undefined}
        aria-label={MAIN_LINEUP_TITLE + (day.date === today ? ' · Today · ' : ' · ') + day.summary + ' · ' + day.action}
        href={day.href} data-difficulty={day.difficulty ?? 'Unrated'}>
        <span>{day.date === today ? 'Today' : (day.date.startsWith(current) ? weekday : shortMonth).format(Date.parse(day.date))}</span>
        <strong>{Number(day.date.slice(8))}</strong>{day.action}
      </a>)}
    </div>
    <div className="daily-dates-heading daily-dates-foot">{legend()}<a href={monthPath(current)}>Archive ›</a></div>
  </>;

  const first = new Date(month + '-01T00:00Z');
  const offset = (first.getUTCDay() + 6) % 7;
  const relative = (n: number) => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n, 1));
  const next = relative(1).toISOString().slice(0,7);
  const previous = relative(-1).toISOString().slice(0,7);
  const length = new Date(relative(1).getTime() - 86400000).getUTCDate();
  const chosen = days.find(day => day.date === selection) ?? days[0];
  return <>
    <div className="daily-dates-heading month-nav">
      {previous >= earliest ? <a href={monthPath(previous)} aria-label="Previous month">‹</a> : <span />}
      <h2>{monthLabel.format(first)}</h2>
      {next <= current ? <a href={monthPath(next)} aria-label="Next month">›</a> : <span />}
    </div>
    <div className="daily-calendar" role="group" aria-label="Choose a Daily Nine game">
      {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(name => <span key={name}>{name}</span>)}
      {Array.from({ length }, (_, i) => {
        const date = month + '-' + String(i + 1).padStart(2, '0');
        const day = days.find(item => item.date === date);
        const state = day?.action === 'Resume' ? '•' : day?.action === 'Results' ? '✓' : '';
        return <button key={date} type="button" disabled={!day}
          style={i ? undefined : { gridColumnStart: offset + 1 }}
          aria-pressed={chosen?.date === date} aria-current={today === date ? 'date' : undefined}
          aria-label={day ? day.summary + ' · ' + day.action : date + ' unavailable'}
          data-difficulty={day ? day.difficulty ?? 'Unrated' : undefined} onClick={() => select(date)}>
          {i + 1}<small aria-hidden="true">{state}</small>
        </button>;
      })}
    </div>
    <div className="daily-dates-foot">{legend()}<span>• In progress　✓ Completed</span></div>
    <div aria-live="polite" className="daily-selection">
      {chosen ? <>
        <h2>Daily Nine</h2>
        <p>{chosen.summary}</p>
        {chosen.detail && <p>{chosen.detail}</p>}
        <a href={chosen.href}>{chosen.action} ›</a>
      </> : <p>No games available this month.</p>}
    </div>
    <form action="/archive" method="get" className="month-jump">
      <label>Jump to <input type="month" name="month" min={earliest} max={current} defaultValue={month}
        required placeholder="YYYY-MM" /></label><button type="submit">Go</button>
    </form>
  </>;
}
