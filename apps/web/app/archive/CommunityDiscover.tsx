'use client';

import React, { useEffect, useRef, useState, type JSX } from 'react';
import { numericDiscoverDate } from '../discoverDateSearch';
import { LineupRow } from '../components/presentation/LineupRow';
import { playCount } from '../lineupIdentity';
import type { LibraryGame } from '../gameLibrary';
import { DiscoverStatus, UnplayedList, ProgressNote, useDiscoverStatus, useStatusSuffix } from './DiscoverStatus';
import { useLocalOfficialHistory } from './OfficialDiscoverRows';
import { useDiscoverGames } from './DiscoverResults';
import type { CommunityListing } from '../community';
import { discoverDifficulty } from './discoverTableModel';
import { ACCOUNT_ID } from '../accountGameResultsContract';

export type PublicListing = CommunityListing & { creatorKey?: string };
type Snapshot = Readonly<{ items: readonly PublicListing[]; asOf: string }>;
type Directory = Snapshot & { accountId?: string };
const noOfficialRows = [] as const;
type State = Directory | 'error' | 'guest' | null;

export function useCommunityDirectory(creator: string | null, mine: boolean, enabled = true): State {
  const [data, setData] = useState<State>(null);
  useEffect(() => {
    if (!enabled) { setData(null); return; }
    let current: AbortController | null = null;
    let timeout: ReturnType<typeof setTimeout>;
    function cancel() {
      current?.abort();
      current = null;
      clearTimeout(timeout);
    }
    function hide() {
      cancel();
      setData(null);
    }
    function load() {
      if (current || (mine && document.visibilityState === 'hidden')) return;
      const controller = new AbortController();
      current = controller;
      const signal = controller.signal;
      timeout = setTimeout(() => { cancel(); setData('error'); }, 8000);
      // Skip a synchronous unmount and coalesce pageshow/visibility/focus.
      queueMicrotask(async () => {
        if (signal.aborted) return;
        try {
          const url = mine ? '/api/account/public-lineups'
            : '/api/community?view=creators' + (creator ? '&creator=' + encodeURIComponent(creator) : '');
          const response = await fetch(url, { signal, cache: 'no-store', credentials: 'same-origin' });
          if (signal.aborted) return;
          if (mine && response.status === 401) { setData('guest'); return; }
          if (!response.ok) throw new Error();
          const value: Directory = await response.json();
          if (!Array.isArray(value?.items) || value.items.length > 50 || !Number.isFinite(Date.parse(value.asOf))) throw new Error();
          if (value.items.some(row => !Number.isFinite(Date.parse(row.publishedAt)))) throw new Error();
          if (mine && (typeof value.accountId !== 'string' || !ACCOUNT_ID.test(value.accountId)
              || value.items.some(row => !row.creatorKey || row.creatorKey !== value.items[0]?.creatorKey))) throw new Error();
          if (creator && value.items.some(row => row.creatorKey !== creator)) throw new Error();
          if (!signal.aborted) setData(value);
        } catch {
          if (!signal.aborted) setData('error');
        } finally {
          if (current === controller) clearTimeout(timeout);
        }
      });
    }
    function visibility() {
      if (document.visibilityState === 'hidden') hide();
      else load();
    }
    function restore(event: PageTransitionEvent | PopStateEvent) {
      if ('persisted' in event && !event.persisted) return;
      hide();
      load();
    }
    if (mine) {
      window.addEventListener('blur', hide);
      window.addEventListener('focus', load);
      window.addEventListener('pagehide', hide);
      document.addEventListener('visibilitychange', visibility);
    }
    // Same-document Back/Forward can keep the public directory mounted.
    // Ordinary search edits use replaceState, which does not fire popstate.
    if (!mine) window.addEventListener('popstate', restore);
    window.addEventListener('pageshow', restore);
    load();
    return () => {
      cancel();
      window.removeEventListener('blur', hide);
      window.removeEventListener('focus', load);
      window.removeEventListener('pagehide', hide);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('popstate', restore);
      window.removeEventListener('pageshow', restore);
    };
  }, [creator, mine, enabled]);
  return enabled ? data : null;
}

const orders = ['Newest', 'This Week', 'All Time', 'New Today', 'Difficulty', 'Avg Score'] as const;
type Order = typeof orders[number];
const published = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const averagePerAB = (row: CommunityListing) => row.average === null ? null : row.average / row.atBats;

// One complete, bounded server snapshot fixes the clock and counts across all filters.
export function communityRows(snapshot: Snapshot, search: string, order: Order, length: string, matchPublishedDate = false) {
  const match = normalize(search.trim());
  const asOf = Date.parse(snapshot.asOf);
  const midnight = asOf - asOf % 86400000;
  return snapshot.items.filter(item => {
    if (order === 'New Today' && Date.parse(item.publishedAt) < midnight) return false;
    const group = item.atBats <= 3 ? '1' : item.atBats <= 6 ? '2' : '3';
    if (length && length !== group) return false;
    const day=new Date(item.publishedAt).toISOString().slice(0,10);
    return normalize(item.title).includes(match) || normalize(item.creator).includes(match)
      || (matchPublishedDate && numericDiscoverDate(match,day.slice(0,4))===day);
  }).sort((a, b) => {
    // Stable sort keeps the RPC's microsecond publication order, then exact puzzle ID.
    if (order === 'This Week') return b.weekPlays - a.weekPlays || b.plays - a.plays;
    if (order === 'All Time') return b.plays - a.plays || b.weekPlays - a.weekPlays;
    if (order === 'Difficulty' || order === 'Avg Score') {
      const left = order === 'Difficulty' ? averagePerAB(a) : a.average;
      const right = order === 'Difficulty' ? averagePerAB(b) : b.average;
      if (left === null || right === null) return Number(left === null) - Number(right === null);
      return (order === 'Difficulty' ? left - right : right - left);
    }
    return 0;
  });
}

function Report({ item, close }: { item: Pick<CommunityListing,'puzzleId'|'title'|'creator'>; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState('');
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  async function report(reason: string) {
    setMessage('Sending…');
    try {
      const response = await fetch('/api/community', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ action: 'report', puzzleId: item.puzzleId, reason }),
      });
      if (response.ok) return setMessage('Thanks. Your report was sent for review.');
      if (response.status === 401) return setMessage('Sign in to report a lineup.');
      if (response.status === 429) return setMessage('Too many reports. Try again later.');
    } catch { /* Never display raw network errors. */ }
    setMessage('Couldn’t confirm your report. Please try again later.');
  }
  return <dialog ref={dialog} onClose={close} className="community-report" aria-labelledby="report-title">
    <h2 id="report-title">Report lineup</h2>
    <p>{item.title} by {item.creator}</p>
    <p role="status">{message}</p>
    {!message && <form onSubmit={event => {
      event.preventDefault();
      void report(String(new FormData(event.currentTarget).get('reason')));
    }}>
      <label className="discover-sort">
        <select name="reason" aria-label="Reason" required defaultValue="">
          <option disabled value="">Choose a reason</option>
          <option value="spam">Spam</option><option value="spoiler">Spoilers</option><option value="abuse">Abuse</option>
        </select>
      </label>
      <button type="submit">Send report</button>
    </form>}
    <button type="button" onClick={() => dialog.current?.close()}>{message ? 'Close' : 'Cancel'}</button>
  </dialog>;
}

type Filters = { search: string; order: Order; length: string };
type LocalQuery = { owner: string; search: string } | null;

// Keep filters on this browser history entry. Never put account or listing
// data in history or send local search text to the server.
function restoredFilters(): Filters {
  const fallback: Filters = { search: '', order: 'Newest', length: '' };
  try {
    const saved = window.history.state?.ibCommunityFilters;
    if (typeof saved?.search === 'string' && saved.search.length <= 80 && orders.includes(saved.order)
        && ['', '1', '2', '3'].includes(saved.length)) return saved;
  } catch { /* History may be restricted. */ }
  return fallback;
}

export function CommunityDiscover({ creator = null, mine = false, controls = false }: {
  creator?: string | null; mine?: boolean; controls?:boolean;
}): JSX.Element {
  const suffix = useStatusSuffix();
  const query = useRef<LocalQuery>(null);
  const data = useCommunityDirectory(creator, mine);
  useEffect(() => {
    if (data && (typeof data === 'string' || data.accountId !== query.current?.owner)) query.current = null;
  }, [data]);
  const href = mine ? '/archive?tab=mine' : '/archive?tab=community' + (creator ? '&creator=' + encodeURIComponent(creator) : '');
  if (data === 'guest') return <p role="status"><a href="/account">Sign in</a> to see your public lineups.</p>;
  if (data === 'error') return <p role="status">Community lineups are unavailable. <a href={href + suffix}>Try again</a></p>;
  if (!data) return <p role="status">Loading community lineups…</p>;
  if (mine && !data.items.length) return <p role="status">You have no public lineups. <a href="/account/creations">Manage my creations</a></p>;
  if (creator && !data.items.length) return <p role="status">No public lineups available. <a href={'/archive?tab=community' + suffix}>All community lineups</a></p>;
  if (!data.items.length) return <p role="status">No community lineups yet. <a href="/create">Create a lineup</a></p>;
  return <CommunityCollection controls={controls} key={mine ? data.accountId : href} query={query} data={data} creator={creator} owner={mine ? data.accountId : undefined} />;
}

function CommunityCollection({ data, creator, owner, query, controls }: {
  controls:boolean;
  query: React.RefObject<LocalQuery>;
  data: Snapshot; creator: string | null; owner: string | undefined;
}) {
  const [filters, setFilters] = useState(() => {
    const saved = restoredFilters();
    if (!owner) return saved;
    return { ...saved, search: query.current?.owner === owner ? query.current.search : '' };
  });
  const { order, length, search } = filters;
  function update(change: Partial<Filters>) {
    selection?.setDrawing(false);
    const next = { ...filters, ...change };
    setFilters(next);
    // A private search may survive BFCache, never an account switch or a new document.
    if (owner) query.current = { owner, search: next.search };
    try {
      window.history.replaceState({ ...window.history.state, ibCommunityFilters: owner ? { ...next, search: '' } : next }, '');
    } catch { /* Local filtering still works without history. */ }
  }
  const { games, custom, mismatch, progress, customStatus, unplayed } = useDiscoverGames(owner);
  const input = useRef<HTMLInputElement>(null);
  const selection = useDiscoverStatus();
  const status = controls ? selection?.value ?? '' : '';
  const fresh = status === 'unplayed' || (controls && selection?.drawing);
  const local = useLocalOfficialHistory(noOfficialRows, !!status && !fresh && progress.guest);
  const pending = progress.pending || (!fresh && progress.guest && !local.history);
  if (mismatch) return <p role="status">Your account changed. <a href="/archive?tab=mine">Refresh My creations</a></p>;
  // Only Community receives raw search text. All already separates dates from literal titles.
  const rows = communityRows(data, search, order, length, true).filter(row => fresh
    ? !owner && !pending && !!row.creatorKey && unplayed.custom(row.puzzleId)
    : !status || (!pending && customStatus(row.puzzleId, local.history) === status));
  const render = (item: PublicListing) => <CommunityLineupRow key={item.puzzleId} item={item} order={order} creator={creator}
    completed={status === 'complete' || custom?.includes(item.puzzleId)}
    hint={games.find(game => game.date === null && game.id === item.puzzleId)} />;
  return <>
    {owner && <p className="library-note">Only your public lineups appear here. <a href="/account/creations">Manage all creations</a></p>}
    {creator && <h2 className="creator-collection-heading">Lineups by <bdi>{data.items[0]?.creator}</bdi></h2>}
    <div className="discover-controls community-filters">
      <div className="discover-search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" strokeLinecap="round" />
        </svg>
        <input type="search" aria-label="Search by lineup or creator" placeholder="Title, creator or date"
          ref={input} maxLength={80} autoComplete="off" value={search} onChange={event => update({ search: event.target.value })} />
        {search && <button className="discover-clear" aria-label="Clear search" onClick={() => { update({ search: '' }); input.current?.focus(); }}>×</button>}
      </div>
      <DiscoverStatus enabled={controls&&!!selection} value={status} onChange={value=>selection?.change(value)}
        filtered={!!length||order!=='Newest'}>
      <div className="discover-controls-heading">
        <label className="discover-sort">
          <select aria-label="Lineup length" value={length} onChange={event => update({ length: event.target.value })}>
            <option value="">All lengths</option>
            <option value="1">1–3 AB</option><option value="2">4–6 AB</option><option value="3">7–10 AB</option>
          </select>
        </label>
        <label className="discover-sort">
          <select aria-label="Sort community lineups" value={order} onChange={event => update({ order: event.target.value as Order })}>
            {orders.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
      </div>
      </DiscoverStatus>
      <div className="discover-list-heading"><h2>{order==='Newest'?'Most recent':order}</h2></div>
    </div>
    {fresh ? <UnplayedList items={rows} pending={pending} guest={progress.guest} community
      errorShown={unplayed.errorShown} unavailable={unplayed.customMissing}
      label="Community lineups" id={item => item.puzzleId} render={render} /> : <>
    {status ? <ProgressNote pending={pending} incomplete={progress.incomplete ||
      (progress.guest && (local.history?.status !== 'ready' || local.history.unreadableRecords > 0))} count={rows.length} /> :
    order==='Newest' && rows.length ? null : <p className="discover-sort-note" role="status">{!rows.length ? 'No lineups match these filters.' :
      order === 'This Week' ? (rows[0]?.weekPlays ? 'Finishes in the last 7 days.' :
        'No finishes in the last 7 days.') :
      order === 'New Today' ? 'First published today (UTC).' : order === 'Difficulty' ? 'Hardest first, based on points per at-bat.' :
      'Plays count eligible finishes.'}</p>}
    {rows.length > 0 && <ul role="list" className="lineup-list" aria-label="Community lineups">
      {rows.map(render)}
    </ul>}
    </>}
  </>;
}

export function CommunityLineupRow({ item, order = 'Newest', creator = null, hint, completed, mixed=false }: {
  item: PublicListing; mixed?:boolean; order?: Order; creator?: string | null; hint: LibraryGame | undefined; completed?: boolean | undefined;
}) {
  const suffix = useStatusSuffix();
  const perAB = averagePerAB(item);
  const difficulty = discoverDifficulty(perAB === null ? null : perAB * 9);
  const active = !completed && hint?.state === 'active';
  const plays = order === 'This Week' ? item.weekPlays + ' this week · ' + item.plays + ' total' : playCount(item.plays);
  const byline = !creator && item.creatorKey
    ? { name: item.creator, href: '/archive?tab=community&creator=' + encodeURIComponent(item.creatorKey) + suffix }
    : undefined;
  const summary = (mixed?'Community · ':'')+(creator || byline ? '' : 'by ' + item.creator + ' · ') +
    published.format(Date.parse(item.publishedAt)) + ' · ' + (difficulty ?? 'Unrated');
  const detail = active ? 'At bat ' + hint.at + ' of ' + hint.total
    : order==='Newest'?'':plays;
  return <li>
    <span className="sr-only">{item.atBats} {item.atBats===1?'at-bat':'at-bats'}</span>
    <LineupRow title={item.title} href={'/custom/' + encodeURIComponent(item.puzzleId)}
      badge={String(item.atBats)} difficulty={difficulty} summary={summary} byline={byline} detail={detail}
      action={active ? 'Resume' : completed || hint?.state === 'complete' ? 'Results' : 'Play'} />
    <LineupReport item={item} />
  </li>;
}
export function LineupReport({ item }: { item: Pick<CommunityListing,'puzzleId'|'title'|'creator'> }) {
  const [reporting, setReporting] = useState(false);
  return <>
    <button type="button" aria-label={'Report ' + item.title} title="Report lineup" aria-haspopup="dialog" onClick={() => setReporting(true)}>
      <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden="true">
        <path d="M5 22V4c5-5 9 4 15 0v10c-6 4-10-5-15 0" />
      </svg>
    </button>
    {reporting && <Report item={item} close={() => setReporting(false)} />}
  </>;
}
