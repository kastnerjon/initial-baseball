'use client';

import React, { useEffect, useRef, useState, type JSX } from 'react';
import { LineupRow } from '../components/presentation/LineupRow';
import { lineupInitials, playCount } from '../lineupIdentity';
import { useGameLibrary } from '../useGameLibrary';
import type { CommunityListing } from '../community';
import { discoverDifficulty } from './discoverTableModel';

type PublicListing = CommunityListing & { creatorKey?: string };
type Snapshot = Readonly<{ items: readonly PublicListing[]; asOf: string }>;
const orders = ['Newest', 'This Week', 'All Time', 'New Today', 'Difficulty', 'Avg Score'] as const;
type Order = typeof orders[number];
const published = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const averagePerAB = (row: CommunityListing) => row.average === null ? null : row.average / row.atBats;

// One complete, bounded server snapshot fixes the clock and counts across all filters.
export function communityRows(snapshot: Snapshot, search: string, order: Order, length: string) {
  const match = normalize(search.trim());
  const asOf = Date.parse(snapshot.asOf);
  const midnight = asOf - asOf % 86400000;
  return snapshot.items.filter(item => {
    if (order === 'New Today' && Date.parse(item.publishedAt) < midnight) return false;
    const group = item.atBats <= 3 ? '1' : item.atBats <= 6 ? '2' : '3';
    if (length && length !== group) return false;
    return normalize(item.title).includes(match) || normalize(item.creator).includes(match);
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

function Report({ item, close }: { item: CommunityListing; close: () => void }) {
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

export function CommunityDiscover({ creator = null }: { creator?: string | null }): JSX.Element {
  const href = '/archive?tab=community' + (creator ? '&creator=' + encodeURIComponent(creator) : '');
  const [revision, refresh] = useState(0);
  const [data, setData] = useState<Snapshot | 'error' | null>(null);
  const [order, setOrder] = useState<Order>('Newest');
  const [length, setLength] = useState('');
  const [search, setSearch] = useState('');
  const [target, setTarget] = useState<CommunityListing | null>(null);
  const games = useGameLibrary(!!data && data !== 'error' && data.items.length > 0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    function restore(event: PageTransitionEvent) {
      if (event.persisted) {
        controller.abort();
        clearTimeout(timeout);
        setTarget(null);
        setData(null);
        refresh(value => value + 1);
      }
    }
    window.addEventListener('pageshow',restore);
    const timeout = setTimeout(() => { controller.abort(); setData('error'); }, 8000);
    // Skip mounts discarded synchronously (e.g. development Strict Mode).
    queueMicrotask(async () => {
      if (controller.signal.aborted) return;
      try {
        const endpoint = '/api/community?view=creators' + (creator ? '&creator=' + encodeURIComponent(creator) : '');
        const response = await fetch(endpoint, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error();
        const value: Snapshot = await response.json();
        if (!Array.isArray(value?.items) || !Number.isFinite(Date.parse(value.asOf))) throw new Error();
        if (creator && value.items.some(item => item.creatorKey !== creator)) throw new Error();
        if (!controller.signal.aborted) setData(value);
      } catch {
        if (!controller.signal.aborted) setData('error');
      } finally { clearTimeout(timeout); }
    });
    return () => {
      window.removeEventListener('pageshow',restore);
      clearTimeout(timeout);
      controller.abort();
    };
  }, [creator,revision]);
  if (data === 'error') return <p role="status">Community lineups are unavailable. <a href={href}>Try again</a></p>;
  if (!data) return <p role="status">Loading community lineups…</p>;
  if (creator && !data.items.length) return <p role="status">No public lineups available. <a href="/archive?tab=community">All community lineups</a></p>;
  if (!data.items.length) return <p role="status">No community lineups yet. <a href="/create">Create a lineup</a></p>;
  const rows = communityRows(data, search, order, length);
  return <>
    {creator && <h2 className="creator-collection-heading">Lineups by <bdi>{data.items[0]?.creator}</bdi></h2>}
    <div className="discover-controls community-filters">
      <div className="discover-search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" strokeLinecap="round" />
        </svg>
        <input type="search" aria-label="Search by lineup or creator" placeholder="Search by lineup or creator"
          ref={input} maxLength={80} autoComplete="off" value={search} onChange={event => setSearch(event.target.value)} />
        {search && <button className="discover-clear" aria-label="Clear search" onClick={() => { setSearch(''); input.current?.focus(); }}>×</button>}
      </div>
      <div className="discover-controls-heading">
        <label className="discover-sort">
          <select aria-label="Lineup length" value={length} onChange={event => setLength(event.target.value)}>
            <option value="">All lengths</option>
            <option value="1">1–3 AB</option><option value="2">4–6 AB</option><option value="3">7–10 AB</option>
          </select>
        </label>
        <label className="discover-sort">
          <select aria-label="Sort community lineups" value={order} onChange={event => setOrder(event.target.value as Order)}>
            {orders.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
      </div>
    </div>
    <p className="discover-sort-note" role="status">{!rows.length ? 'No lineups match these filters.' :
      order === 'This Week' ? (rows[0]?.weekPlays ? 'Finishes in the last 7 days.' :
        'No finishes in the last 7 days.') :
      order === 'New Today' ? 'First published today (UTC).' : order === 'Difficulty' ? 'Hardest first, based on points per at-bat.' :
      'Plays count eligible finishes.'}</p>
    {rows.length > 0 && <ul role="list" className="lineup-list" aria-label="Community lineups">
      {rows.map(item => {
        const perAB = averagePerAB(item);
        // Compare with the Official tiers on a nine-at-bat scale.
        const difficulty = discoverDifficulty(perAB === null ? null : perAB * 9);
        const hint = games.find(game => game.date === null && game.id === item.puzzleId);
        const active = hint?.state === 'active';
        const plays = order === 'This Week' ? item.weekPlays + ' this week · ' + item.plays + ' total' : playCount(item.plays);
        const byline = !creator && item.creatorKey
          ? { name: item.creator, href: '/archive?tab=community&creator=' + encodeURIComponent(item.creatorKey) }
          : undefined;
        const summary = (creator || byline ? '' : 'by ' + item.creator + ' · ') + plays + ' · ' + (difficulty ?? 'Unrated');
        const detail = active ? 'At bat ' + hint.at + ' of ' + hint.total
          : item.atBats + ' AB · ' + published.format(Date.parse(item.publishedAt));
        return <li key={item.puzzleId}>
          <LineupRow title={item.title} href={'/custom/' + encodeURIComponent(item.puzzleId)}
            badge={lineupInitials(item.title)} difficulty={difficulty} summary={summary} byline={byline} detail={detail}
            action={active ? 'Resume' : hint?.state === 'complete' ? 'Results' : 'Play'} />
          <button type="button" aria-label={'Report ' + item.title} title="Report lineup" aria-haspopup="dialog" onClick={() => setTarget(item)}>
            <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden="true">
              <path d="M5 22V4c5-5 9 4 15 0v10c-6 4-10-5-15 0" />
            </svg>
          </button>
        </li>;
      })}
    </ul>}
    {target && <Report item={target} close={() => setTarget(null)} />}
  </>;
}
