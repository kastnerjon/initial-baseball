'use client';

import React, { useEffect, useRef, useState, useTransition, type JSX } from 'react';
import { AllPick, DiscoverStatus, useDiscoverStatus, type ProgressFilter } from './DiscoverStatus';
import { useRouter, useSearchParams } from 'next/navigation';
import { numericDiscoverDate } from '../discoverDateSearch';
import { getPacificDailyDateString } from '../getPacificDailyDateString';
import type { DiscoverOrder } from '../officialDiscoverQuery';

export function discoverSearchUrl(text: string, order: DiscoverOrder, fixedDate?: string, literalTitle = false, listing = false, all = false): string {
  const query = new URLSearchParams();
  if (all) query.set('tab', 'all');
  if (text.trim()) query.set(literalTitle ? 'q' : 'search', text.trim());
  if (fixedDate) query.set('date', fixedDate);
  if (order !== 'newest') query.set('sort', order);
  const suffix = query.toString();
  return suffix ? '/archive?' + suffix : listing ? '/archive?sort=newest' : '/archive?tab=official';
}

/** Debounced server navigation, not a filter of the already-loaded page. */
export function DiscoverSearchControls({ initialText, initialOrder, fixedDate, initialLiteralTitle = false, landing = false, all = false, hot = false, selectedDay, controls = false, status = '' }: {
  controls?: boolean; hot?:boolean; selectedDay?:string|undefined; status?: ProgressFilter; initialText: string; initialOrder: DiscoverOrder; all?: boolean; landing?: boolean; fixedDate?: string | undefined; initialLiteralTitle?: boolean;
}): JSX.Element {
  const router = useRouter();
  const routeKey = useSearchParams()?.toString() ?? '';
  const selection = useDiscoverStatus();
  const [standalone, setStandalone] = useState(status);
  const choice = selection?.value ?? standalone;
  const setChoice = selection?.change ?? setStandalone;
  const [value, setValue] = useState(initialText);
  const [order, setOrder] = useState(initialOrder);
  const [date, setDate] = useState(fixedDate);
  // Existing literal-title URLs retain their interpretation until the text is edited.
  const [literalTitle, setLiteralTitle] = useState(initialLiteralTitle);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const ownNavigations = useRef(new Map<string, number>());

  useEffect(() => {
    const ownRevision = ownNavigations.current.get(routeKey);
    ownNavigations.current.delete(routeKey);
    // Acknowledging our own navigation must not normalize the editable draft.
    // This includes trailing spaces at the current revision and older responses.
    if (ownRevision !== undefined) return;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    ownNavigations.current.clear();
    setChoice(status);
    setValue(initialText);
    setOrder(initialOrder);
    setDate(fixedDate);
    setLiteralTitle(initialLiteralTitle);
  }, [routeKey, initialText, initialOrder, fixedDate, initialLiteralTitle, status, setChoice]);

  useEffect(() => {
    const cancel = () => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
      ownNavigations.current.clear();
    };
    window.addEventListener('popstate', cancel);
    window.addEventListener('ib:official-day', cancel);
    return () => { window.removeEventListener('popstate', cancel);window.removeEventListener('ib:official-day', cancel);cancel(); };
  }, []);

  // Picking or returning can race an edit just like sorting or searching.
  // An acknowledgement must not reset the draft or cancel a newer debounce.
  function replaceOwned(url: string) {
    const key = url.split('?')[1] ?? '';
    ownNavigations.current.set(key, ++revision.current);
    if (ownNavigations.current.size > 16) {
      const oldest = ownNavigations.current.keys().next().value;
      if (oldest !== undefined) ownNavigations.current.delete(oldest);
    }
    startTransition(() => router.replace(url, { scroll: false }));
  }

  function destination(text: string, nextOrder: DiscoverOrder, nextDate: string|undefined, asTitle:boolean) {
    const base=discoverSearchUrl(text,nextOrder,nextDate,asTitle,!landing&&!hot&&!selectedDay,all);
    if(all) return base;
    const params=new URLSearchParams(base.split('?')[1]);
    if(hot||selectedDay||selection) params.set('tab',hot?'hot':'official');
    if(selectedDay){
      const searched = !asTitle && !nextDate ? numericDiscoverDate(text.trim(),getPacificDailyDateString().slice(0,4)) : undefined;
      params.set('day',searched ?? selectedDay);
    }
    return '/archive?'+params;
  }

  function navigate(text: string, nextOrder: DiscoverOrder, nextDate: string | undefined, asTitle: boolean, debounce = false, filter = choice) {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    const commit = () => {
      timer.current = null;
      const base = destination(text,nextOrder,nextDate,asTitle);
      replaceOwned(filter ? base + '&status=' + filter : base);
    };
    if (debounce) timer.current = setTimeout(commit, 300);
    else commit();
  }

  return <form className="discover-controls" action="/archive" method="get" aria-label={hot ? 'Search Hot lineups' : all ? 'Search all lineups' : 'Search official lineups'}
    onSubmit={event => { event.preventDefault(); navigate(value, order, date, literalTitle); }}>
    <input type="hidden" name="tab" value={hot?'hot':all?'all':'official'} />
    {selectedDay&&<input type="hidden" name="day" value={selectedDay}/>}
    <div className="discover-search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" strokeLinecap="round" />
      </svg>
      <input ref={input} type="search" name={literalTitle ? "q" : "search"} maxLength={80} value={value}
        aria-label={all||hot ? 'Search by title, creator or date' : 'Search by title or date'}
        placeholder={all||hot ? 'Title, creator or date' : selectedDay?(landing?'Search this date':'Search '+selectedDay):'Search by title or date'} enterKeyHint="search"
        autoComplete="off" onChange={event => {
          const text = event.target.value; setValue(text); setLiteralTitle(false);
          navigate(text, order, date, false, true);
        }} />
      {(value || date) && <button type="button" className="discover-clear" aria-label="Clear search" onClick={() => {
        setValue(''); setDate(undefined); setLiteralTitle(false); navigate('', order, undefined, false); input.current?.focus();
      }}>×</button>}
    </div>
    {date && <div className="discover-active-date">
      <input name="date" type="hidden" value={date} />
      <button type="button" onClick={() => { setDate(undefined); setLiteralTitle(true); navigate(value, order, undefined, true); }}>
        Date: {date} ×
      </button>
    </div>}
    {(controls||(!landing&&!hot))&&<DiscoverStatus enabled={controls} filtered={order!=='newest'} value={choice} onChange={next => {
      setChoice(next); navigate(value, order, date, literalTitle, false, next);
    }}>
      {!landing&&!hot&&
      <label className="discover-sort">
        <span className="sr-only">Sort lineups</span>
        <select name="sort" value={order} onChange={event => {
          const next = event.target.value === 'oldest' ? 'oldest' : 'newest';
          setOrder(next); navigate(value, next, date, literalTitle);
        }}><option value="newest">Newest</option><option value="oldest">Oldest</option></select>
      </label>
      }
    </DiscoverStatus>}
    {all&&<div className="discover-list-heading">
      <h2>{order==='oldest'?'Oldest first':'Most recent'}</h2>
      {controls&&<AllPick value={choice} onDraw={() => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
      const params = new URLSearchParams(routeKey);
      // Include an uncommitted search immediately. Otherwise keep the
      // original URL (including its cursor) intact for Back to list.
      if (value !== initialText || order !== initialOrder || date !== fixedDate || choice !== status
        || literalTitle !== initialLiteralTitle) {
        const base = discoverSearchUrl(value, order, date, literalTitle, !landing, all);
        const destination = base + (choice ? '&status=' + choice : '') + (selection?.drawing ? '' : '&pick=1');
        replaceOwned(destination);
        return;
      }
      params.set('tab','all');
      if (selection?.drawing) params.delete('pick');
      else params.set('pick','1');
      replaceOwned('/archive' + (params.size ? '?' + params : ''));
      }} />}
    </div>}
    <button type="submit" className="sr-only">Search</button>
    <span className="sr-only" role="status">{pending ? 'Updating lineups' : ''}</span>
  </form>;
}
