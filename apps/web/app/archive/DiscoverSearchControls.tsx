'use client';

import React, { useEffect, useRef, useState, useTransition, type JSX } from 'react';
import { useRouter } from 'next/navigation';
import type { DiscoverOrder } from '../officialDiscoverQuery';

export function discoverSearchUrl(text: string, order: DiscoverOrder, fixedDate?: string): string {
  const query = new URLSearchParams();
  if (text.trim()) query.set('search', text.trim());
  if (fixedDate) query.set('date', fixedDate);
  if (order !== 'newest') query.set('sort', order);
  const suffix = query.toString();
  return suffix ? '/archive?' + suffix : '/archive';
}

/** Debounced server navigation, not a filter of the already-loaded page. */
export function DiscoverSearchControls({ initialText, initialOrder, fixedDate }: {
  initialText: string; initialOrder: DiscoverOrder; fixedDate?: string | undefined;
}): JSX.Element {
  const router = useRouter();
  const [value, setValue] = useState(initialText);
  const [order, setOrder] = useState(initialOrder);
  const [date, setDate] = useState(fixedDate);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current); }, []);

  function navigate(text: string, nextOrder: DiscoverOrder, nextDate: string | undefined, debounce = false) {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    const commit = () => {
      timer.current = null;
      startTransition(() => router.replace(discoverSearchUrl(text, nextOrder, nextDate), { scroll: false }));
    };
    if (debounce) timer.current = setTimeout(commit, 300);
    else commit();
  }

  return <form className="discover-controls" action="/archive" method="get" aria-label="Search official lineups"
    onSubmit={event => { event.preventDefault(); navigate(value, order, date); }}>
    <div className="discover-controls-heading">
      <h2>Official</h2>
      <label className="discover-sort">
        <span className="sr-only">Sort lineups</span>
        <select name="sort" value={order} onChange={event => {
          const next = event.target.value === 'oldest' ? 'oldest' : 'newest';
          setOrder(next); navigate(value, next, date);
        }}><option value="newest">Newest</option><option value="oldest">Oldest</option></select>
      </label>
    </div>
    <div className="discover-search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" strokeLinecap="round" />
      </svg>
      <input ref={input} type="search" name="search" maxLength={80} value={value}
        aria-label="Search by title or date" placeholder="Search by title or date" enterKeyHint="search"
        autoComplete="off" onChange={event => {
          const text = event.target.value; setValue(text); navigate(text, order, date, true);
        }} />
      {(value || date) && <button type="button" className="discover-clear" aria-label="Clear search" onClick={() => {
        setValue(''); setDate(undefined); navigate('', order, undefined); input.current?.focus();
      }}>×</button>}
    </div>
    {date && <div className="discover-active-date">
      <input name="date" type="hidden" value={date} />
      <button type="button" onClick={() => { setDate(undefined); navigate(value, order, undefined); }}>
        Date: {date} ×
      </button>
    </div>}
    <button type="submit" className="sr-only">Search</button>
    <span className="sr-only" role="status">{pending ? 'Updating lineups' : ''}</span>
  </form>;
}
