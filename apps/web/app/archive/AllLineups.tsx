'use client';

import React, { type JSX } from 'react';
import { LineupRow } from '../components/presentation/LineupRow';
import { lineupInitials, playCount } from '../lineupIdentity';
import { ProgressNote, UnplayedList, type ProgressFilter } from './DiscoverStatus';
import { useDiscoverGames } from './DiscoverResults';
import type { DiscoverFilter } from '../officialDiscoverQuery';
import { dailyResultPath } from '../dailyResultNavigation';
import { officialDiscoverStatus, useLocalOfficialHistory, type OfficialDiscoverRow } from './OfficialDiscoverRows';
import { CommunityLineupRow, communityRows, useCommunityDirectory, type PublicListing } from './CommunityDiscover';
import { discoverDifficulty, type DiscoverMetrics } from './discoverTableModel';

type Page = {
  rows: readonly OfficialDiscoverRow[];
  filter: DiscoverFilter;
  afterDate: string | null;
  throughDate: string | null;
};
type Item = { date: string } & ({ official: OfficialDiscoverRow } | { community: PublicListing });

// The Official cursor can split a single date across multiple pages. Public
// Community rows precede the first Official slot that day, so the previous
// boundary is exclusive and the current one inclusive, even for a split day.
export function mergeLineups({ rows, filter, afterDate, throughDate }: Page, community: readonly PublicListing[]): Item[] {
  const direction = filter.order === 'oldest' ? 1 : -1;
  const compare = (a: string, b: string) => direction * a.localeCompare(b);
  const combined: Item[] = [];
  for (const item of community) {
    // Use the same UTC publication date the Community row displays.
    const date = new Date(item.publishedAt).toISOString().slice(0, 10);
    if (filter.date && filter.date !== date) continue;
    if (afterDate && compare(date, afterDate) <= 0) continue;
    if (throughDate && compare(date, throughDate) > 0) continue;
    combined.push({ date, community: item });
  }
  for (const row of rows) combined.push({ date: row.date, official: row });
  // Stable ties preserve the exact official edition order and public RPC order.
  return combined.sort((a, b) => compare(a.date, b.date));
}

const fullDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function AllLineups({ metrics, progressFilter = '', officialOnly = false, ...page }: Page & {
  progressFilter?: ProgressFilter; officialOnly?: boolean;
  metrics: Readonly<Record<string, DiscoverMetrics>> | undefined;
}): JSX.Element {
  const data = useCommunityDirectory(null, false, !officialOnly);
  const fresh = progressFilter === 'unplayed';
  const { games, allowLocal, completed, custom, progress, customStatus, unplayed } = useDiscoverGames();
  const local = useLocalOfficialHistory(page.rows, true,
    progressFilter && progress.guest && progress.cutoff ? progress.cutoff : null,
    fresh ? unplayed.scope : undefined, fresh ? progress.cutoff : undefined);
  const available = data !== null && typeof data !== 'string';
  const publicRows = available ? communityRows(data, page.filter.title ?? '', 'Newest', '') : [];
  const [limit, setLimit] = React.useState(30);
  const pending = progress.pending || !local.history || (!officialOnly && !data);
  const incomplete = progress.incomplete || local.history?.status !== 'ready' || local.history.unreadableRecords > 0
    || page.rows.some(row => !row.identity);
  function officialState(row: OfficialDiscoverRow) {
    const id = row.identity?.puzzleId;
    const hint = games.find(game => game.date === row.date && game.id === id);
    const status = completed(row.identity) ? 'Results' : allowLocal(row.identity)
      ? officialDiscoverStatus(row, local.history, local.saved) : 'Play';
    const complete = status === 'Results' || hint?.state === 'complete';
    const active = !complete && (hint?.state === 'active' || status === 'Resume');
    return { id, hint, status, complete, active };
  }
  const items = mergeLineups(page, publicRows).filter(item => {
    if (!progressFilter) return true;
    if (pending || !progress.known || (!officialOnly && !available)) return false;
    if (fresh) {
      if ('community' in item) return !!item.community.creatorKey && unplayed.custom(item.community.puzzleId);
      const id = item.official.identity;
      return !!id && item.official.date === id.puzzleDate && item.official.status === 'Play / resume'
        && local.empty.has(id.puzzleId) && unplayed.daily(id);
    }
    if ('community' in item) return customStatus(item.community.puzzleId,local.history) === progressFilter;
    const state = officialState(item.official);
    return progressFilter === 'complete' ? state.complete : state.active;
  });
  function render(item: Item) {
    if ('community' in item) {
      const row = item.community;
      return <CommunityLineupRow key={row.puzzleId} item={row} completed={progressFilter === 'complete' || custom?.includes(row.puzzleId)}
        hint={games.find(game => game.date === null && game.id === row.puzzleId)} />;
    }
    const row = item.official;
    const {id, hint, status, complete, active} = officialState(row);
    const href = status === 'Results' && row.identity ? dailyResultPath(row.identity) : row.href;
    const stats = id ? metrics?.[id] : undefined;
    const difficulty = discoverDifficulty(stats?.average);
    const date = fullDate.format(Date.parse(row.date));
    const summary = progressFilter ? '' : stats ? playCount(stats.plays) + ' · ' + (difficulty ?? 'Unrated') : 'Stats unavailable';
    return <li key={row.href}><LineupRow title={row.title} href={href}
      badge={row.status === 'Play / resume' ? String(Number(row.date.slice(8))) : lineupInitials(row.title)}
      difficulty={difficulty} summary={'Official · ' + date + (summary ? ' · ' + summary : '')}
      action={complete ? 'Results' : active ? 'Resume' : 'Play'}
      detail={!complete && hint?.state === 'active' ? 'At bat ' + hint.at + ' of ' + hint.total : ''} /></li>;
  }
  const label = officialOnly ? 'Official lineups' : 'All lineups';
  if (fresh && typeof data !== 'string') return <UnplayedList label={label} items={items} render={render}
    id={item => 'community' in item ? item.community.puzzleId : item.official.href}
    pending={pending} guest={progress.guest} errorShown={unplayed.errorShown} community={false} unavailable={unplayed.dailyMissing || local.failed
      || local.history?.status !== 'ready' || local.history.unreadableRecords > 0
      || (!officialOnly && unplayed.customMissing) || page.rows.some(row => !row.identity)} />;
  return <>
    {progressFilter && typeof data !== 'string' && <ProgressNote pending={pending} incomplete={incomplete} count={items.length} />}
    {!officialOnly && data === null && <p role="status">Loading Community lineups…</p>}
    {typeof data === 'string' && <p role="status">Community lineups are unavailable. <button type="button" className="discover-reset"
      onClick={() => window.location.reload()}>Try again</button></p>}
    {!progressFilter && available && !items.length && <p role="status">{page.throughDate ? 'No playable lineups on this page.' : 'No matching playable lineups.'}</p>}
    {items.length > 0 && <ul className="lineup-list" role="list" aria-label={label}>
      {(progressFilter ? items.slice(0,limit) : items).map(render)}
    </ul>}
    {progressFilter && items.length > limit && <button className="discover-reset" type="button"
      onClick={() => setLimit(n => n + 30)}>More lineups →</button>}
  </>;
}
