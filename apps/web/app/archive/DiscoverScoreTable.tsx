'use client';

import { formatDailyNinePercentileOrdinal } from '../formatDailyNinePercentileOrdinal';
import { useRouter } from 'next/navigation';
import { useOfficialDateRefresh } from './useOfficialDateRefresh';
import { MAIN_LINEUP_TITLE, primaryLineupTitle } from '../officialLineupDisplay';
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
  display?: Readonly<{ today: string; earliest: string; strip?: boolean; month?: string; day?: string | undefined }> | undefined;
  rows: readonly OfficialDiscoverRow[]; history: BrowserCompletedGameHistory | null; saved: ReadonlySet<string>;
  metrics?: Readonly<Record<string, DiscoverMetrics>> | undefined; dateOrder?: 'newest' | 'oldest' | undefined;
  dateSortHref?: string | undefined; hasMore?: boolean | undefined;
}): JSX.Element {
  const [sort, setSort] = useState<DiscoverSort>({ column: 'date', ascending: dateOrder === 'oldest' });
  useEffect(() => setSort({ column: 'date', ascending: dateOrder === 'oldest' }), [dateOrder, rows]);
  const { games, allowLocal, completed } = useDiscoverGames();
  const dated = display && !display.strip;
  const selected = dated ? display.day ?? rows[0]?.date : undefined;
  const visible = React.useMemo(() => !display ? rows
    : display.strip ? [] : rows.filter(row => row.date === selected), [rows, display, selected]);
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
    const score = game ? game.score + (dated && game.maximum !== null ? '/' + game.maximum : '') + ' pts' + (typeof data.percentile === 'number'
      ? ' · ' + formatDailyNinePercentileOrdinal(data.percentile) + ' percentile' : '') : '';
    return { row, data, difficulty, action, href, summary: summary.filter(Boolean).join(' · '),
      detail: practice ? row.status : result ? score : active ? 'At bat ' + hint.at + ' of ' + hint.total : '',
      daily: row.status === 'Play / resume' };

  }).sort((a, b) => compareDiscoverRows(a.data, b.data, sort));
  const list = dated ? records.filter(item => item.row.date === selected) : records;
  const lineups = <ul role="list" className="lineup-list" aria-label="Playable official lineups">
    {list.map(({ row, action, href, summary, detail, difficulty, daily, data }) => {
      const level = data.plays === null ? 'Stats unavailable' : difficulty ?? 'Unrated';
      return <li key={row.href}>
        <LineupRow title={dated && daily ? primaryLineupTitle(row.date, row.title) : row.title} href={href}
          badge={dated ? '9' : daily ? String(Number(row.date.slice(8))) : lineupInitials(row.title)}
          difficulty={difficulty} summary={dated ? [level, detail].filter(Boolean).join(' · ') : summary}
          action={action} detail={dated ? '' : detail} />
      </li>;
    })}
  </ul>;
  if (display) {
    const days = new Map<string, Day>();
    for (const record of records) {
      if (display.strip && !record.daily) continue;
      const date = record.row.date;
      const previous = days.get(date);
      days.set(date, previous ? { ...previous, count: (previous.count ?? 1) + 1 } : { ...record, date });
    }
    return <LiveDailyDates key={display.month ?? 'recent'} today={display.today} earliest={display.earliest} month={display.month}
      days={[...days.values()]} official={dated ? { selected, lineups } : undefined} />;
  }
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
      {(sort.column !== 'date' || !dateSortHref) && <button type="button" aria-label={sort.ascending ? 'Sort descending' : 'Sort ascending'}
            onClick={() => setSort(nextDiscoverSort(sort, sort.column))}>{sort.ascending ? '↑' : '↓'}</button>}
    </div>
    <span className="sr-only" role="status">{sort.ascending ? 'Ascending. ' : 'Descending. '}
      {hasMore && sort.column !== 'date' && 'Sorted on this page.'}</span>
    {lineups}
  </>;
}

type Day = Readonly<{
  date: string; href: string; action: string; difficulty: string | null;
  summary: string; detail: string; count?: number;
}>;
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortMonth = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
const monthPath = (month: string) => '/archive?month=' + month;
const countLabel = ({ count = 1 }: Day) => count === 1 ? '1 game' : count + ' games';

function OfficialDateLink({ href, ...props }: React.ComponentPropsWithoutRef<'a'> & { href: string }) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  return <a {...props} href={href} aria-busy={pending || undefined} onClick={event => {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    if (props['aria-current'] === 'date') return;
    // Cancel the previous day's debounced text before starting server navigation.
    window.dispatchEvent(new Event('ib:official-day'));
    startTransition(() => router.push(href, { scroll: false }));
  }} />;
}

function legend() {
  return <span className="daily-dates-legend">{['Easy','Medium','Hard','Unrated'].map(level =>
    <span key={level}><i data-difficulty={level} />{level}</span>)}</span>;
}

function LiveDailyDates(props: React.ComponentProps<typeof DailyDates>) {
  const stale = useOfficialDateRefresh(props.today);
  return <DailyDates {...props} stale={stale} />;
}

export function DailyDates({ days, today: serverDay, stale, month, earliest, official }: {
  stale?: boolean;
  days: readonly Day[]; today: string; month: string | undefined; earliest: string;
  official?: { selected: string | undefined; lineups: JSX.Element } | undefined;
}): JSX.Element {
  const [selection, select] = useState<string | null>(null);
  const today = stale ? null : serverDay;
  const current = serverDay.slice(0,7);
  const chosen = official ? days.find(day => day.date === official.selected)
    : days.find(day => day.date === selection) ?? days[0];
  const selectedLineups = official && chosen ? <>
    <span role="status" className="sr-only">{fullDate.format(Date.parse(chosen.date))} · {countLabel(chosen)}</span>
    {official.lineups}
  </> : official?.selected ? <p role="status">No games available for {fullDate.format(Date.parse(official.selected))}.</p> : null;
  if (official && !month) {
    const date = official.selected ?? serverDay;
    return <>
      <div className="daily-dates-heading official-month">
        <h2>{monthLabel.format(Date.parse(date))}</h2>
        <a href={monthPath(date.slice(0, 7)) + '&day=' + date}>
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <rect x="2" y="4" width="16" height="14" rx="2"/><path d="M2 9h16M6 2v5M14 2v5"/>
          </svg>Archive <span aria-hidden="true">›</span>
        </a>
      </div>
      <div className="official-dates" role="group" aria-label="Recent official dates">
        {days.map(day => <OfficialDateLink key={day.date} href={'/archive?tab=official&day=' + day.date}
          aria-label={(day.date === today ? 'Today · ' : '') + fullDate.format(Date.parse(day.date)) + ' · ' + countLabel(day)}
          aria-current={day.date === date ? 'date' : undefined}>
          <span>{day.date === today ? 'Today' : weekday.format(Date.parse(day.date))}</span>
          <strong>{shortDate.format(Date.parse(day.date))}</strong>{countLabel(day)}
        </OfficialDateLink>)}
      </div>
      {selectedLineups ?? <p>No games available.</p>}
    </>;
  }
  if (!month) return <>
    <div className="daily-dates-heading">
      <h2>Daily Nine</h2>
      <strong>{monthLabel.format(Date.parse(serverDay))}</strong>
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
  return <>
    <div className="daily-dates-heading month-nav">
      {previous >= earliest ? <a href={monthPath(previous)} aria-label="Previous month">‹</a> : <span />}
      <h2>{monthLabel.format(first)}</h2>
      {next <= current ? <a href={monthPath(next)} aria-label="Next month">›</a> : <span />}
    </div>
    <div className="daily-calendar" role="group" aria-label={official ? 'Choose an official date' : 'Choose a Daily Nine game'}>
      {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(name => <span key={name}>{name}</span>)}
      {Array.from({ length }, (_, i) => {
        const date = month + '-' + String(i + 1).padStart(2, '0');
        const day = days.find(item => item.date === date);
        const state = day?.action === 'Resume' ? '•' : day?.action === 'Results' ? '✓' : '';
        if (official && day) return <OfficialDateLink key={date} href={monthPath(month) + '&day=' + date}
          style={i ? undefined : { gridColumnStart: offset + 1 }}
          aria-current={chosen?.date === date ? 'date' : undefined}
          aria-label={fullDate.format(Date.parse(date)) + ' · ' + countLabel(day) + (day.count ? '' : ' · ' + day.action)}>
          {i + 1}<small aria-hidden="true">{day.count ? '×' + day.count : state}</small>
        </OfficialDateLink>;
        return <button key={date} type="button" disabled={!day}
          style={i ? undefined : { gridColumnStart: offset + 1 }}
          aria-pressed={chosen?.date === date} aria-current={!official && today === date ? 'date' : undefined}
          aria-label={day ? day.summary + ' · ' + day.action : date + ' unavailable'}
          data-difficulty={day ? day.difficulty ?? 'Unrated' : undefined} onClick={() => select(date)}>
          {i + 1}<small aria-hidden="true">{state}</small>
        </button>;
      })}
    </div>
    <div className="daily-dates-foot">{!official && legend()}<span>• In progress　✓ Completed</span></div>
    {selectedLineups ?? <div aria-live="polite" className="daily-selection">
      {chosen ? <>
        <h2>Daily Nine</h2>
        <p>{chosen.summary}</p>
        {chosen.detail && <p>{chosen.detail}</p>}
        <a href={chosen.href}>{chosen.action} ›</a>
      </> : <p>No games available this month.</p>}
    </div>}
    <form action="/archive" method="get" className="month-jump">
      <label>Jump to <input type="month" name="month" min={earliest} max={current} defaultValue={month}
        required placeholder="YYYY-MM" /></label><button type="submit">Go</button>
    </form>
  </>;
}
