'use client';

import React, { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { DiscoverSources } from '../components/presentation/DiscoverSources';

export type ProgressFilter = 'active' | 'complete' | 'unplayed' | '';
export const parseStatus = (s: unknown): ProgressFilter => s === 'unplayed' || s === 'active' || s === 'complete' ? s : '';
const Status = createContext<{ drawing: boolean; setDrawing: (show: boolean) => void; mine: boolean;
  value: ProgressFilter; change: (value:ProgressFilter) => void } | null>(null);
export function useDiscoverStatus() { return useContext(Status); }

export function useStatusSuffix() {
  const status = useDiscoverStatus()?.value;
  return status ? '&status=' + status : '';
}

// Community keeps search text private in its own history entry. Carry only
// the public status choice across source links and Back.
export function DiscoverBrowser({selected, initial, children, pick = false}: {
  pick?: boolean;
  selected: React.ComponentProps<typeof DiscoverSources>['selected']; initial:ProgressFilter; children:React.ReactNode;
}) {
  const [value,setValue] = useState(initial);
  const [drawing,setDrawing] = useState(false);
  const local = selected === 'community' || selected === 'mine' || selected === null;
  useEffect(() => {
    if (!local) return;
    function restore() {
      const status = new URLSearchParams(location.search).get('status');
      setDrawing(false);
      setValue(parseStatus(status));
    }
    restore();
    window.addEventListener('popstate',restore);
    return () => window.removeEventListener('popstate',restore);
  }, [local,initial]);
  function changeLocal(next: ProgressFilter) {
    setDrawing(false);
    setValue(next);
    try {
      const url = new URL(location.href);
      if (next) url.searchParams.set('status',next);
      else url.searchParams.delete('status');
      history.replaceState(history.state, '', url);
    } catch { /* The current list still filters if history is restricted. */ }
  }
  return <Status.Provider value={{ value, drawing: local ? drawing : pick, setDrawing, mine: selected === 'mine',
    change: local ? changeLocal : setValue }}>
    <DiscoverSources selected={selected} status={value} />
    {children}
  </Status.Provider>;
}

export function DiscoverStatus({ value, onChange, onDraw }: {
  value: ProgressFilter; onChange: (value: ProgressFilter) => void; onDraw?: () => void;
}) {
  const status = useDiscoverStatus();
  const reason = status?.mine ? 'Surprise Me skips your own lineups.'
    : value === 'active' || value === 'complete' ? 'Choose All statuses or Unplayed to use Surprise Me.' : '';
  return <div className="discover-progress">
    <label>
      <span className="sr-only">Game status</span>
      <select value={value} onChange={e => onChange(parseStatus(e.target.value))}>
        <option value="">All statuses</option>
        <option value="unplayed">Unplayed</option>
        <option value="active">In progress</option>
        <option value="complete">Completed</option>
      </select>
    </label>
    <button type="button" className="discover-pick" disabled={!!reason}
      onClick={onDraw ?? (() => status?.setDrawing(!status.drawing))}>
      {status?.drawing ? 'Back to list' : 'Surprise Me'}
    </button>
    {reason && <span className="library-note">{reason}</span>}
  </div>;
}

// Mount only once a complete filtered source is ready. Keep the choice
// in memory, never a personal ID or title in the URL or browser history.
function SinglePick<T>({ items, render, id }: { items: T[]; render: (item:T) => ReactNode; id: (item:T) => string }) {
  const [choice, setChoice] = useState(() => id(items[Math.floor(Math.random() * items.length)]!));
  const selected = items.find(item => id(item) === choice) ?? items[0]!;
  const others = items.filter(item => id(item) !== id(selected));
  return <div aria-live="polite" aria-atomic="true">
    <p className="library-note">Your pick</p>
    <ul role="list" className="lineup-list" aria-label="Your pick">{render(selected)}</ul>
    {others.length > 0 && <button type="button" className="discover-reset"
      onClick={() => setChoice(id(others[Math.floor(Math.random() * others.length)]!))}>Pick another</button>}
  </div>;
}

export function UnplayedList<T>({ items, pending, guest, unavailable, errorShown, community, render, id, label }: {
  items: T[]; pending:boolean; guest:boolean; unavailable:boolean; errorShown:boolean; community:boolean;
  render: (item:T) => ReactNode; id:(item:T) => string; label:string;
}) {
  const [limit, setLimit] = useState(30);
  const status = useDiscoverStatus();
  if (errorShown) return null;
  if (pending) return <p role="status">Checking unplayed games…</p>;
  if (status?.mine) return <p role="status">Your own lineups are excluded from Unplayed.</p>;
  const note = guest && community
    ? 'Sign in to check Community games.' : guest ? 'Daily Nine only, based on this browser.'
    : !community ? 'Based on this account. Daily Nine from Jan 1, 2027. No themed games. '
      + 'Hints count as progress here. Other devices see progress after your first guess or Give Up.'
    : 'Based on this account. Your own lineups are excluded. Games created in this browser may open in preview.';
  return <>
    <p role="status" className="library-note">
      {items.length ? (status?.drawing ? '' : items.length + (items.length === 1 ? ' unplayed game. ' : ' unplayed games. '))
        : 'No verified unplayed games. '}{(!unavailable || items.length > 0) && note}
      {unavailable && <> Some games couldn’t be checked. <button type="button" className="discover-reset" onClick={() => window.location.reload()}>Try again</button></>}
    </p>
    {items.length > 0 && (status?.drawing ? <SinglePick items={items} render={render} id={id} /> : <>
      <ul role="list" className="lineup-list" aria-label={label}>{items.slice(0,limit).map(render)}</ul>
      {items.length > limit && <button type="button" className="discover-reset" onClick={() => setLimit(n => n+30)}>More lineups →</button>}
    </>)}
  </>;
}

export function ProgressNote({ pending, incomplete, count }: { pending:boolean; incomplete:boolean; count:number }) {
  return <p role="status" className="library-note">{pending ? 'Checking saved games…'
    : incomplete ? (count ? 'Showing saved matches only. ' : 'No saved matches found. ') + 'Some progress may be missing.'
    : count === 0 ? 'No matching games found.'
    : count + (count === 1 ? ' matching game' : ' matching games')}</p>;
}
