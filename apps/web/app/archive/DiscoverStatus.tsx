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
export function DiscoverBrowser({selected, initial, children, pick = false, ranked = false}: {
  ranked?: boolean; pick?: boolean;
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
    <DiscoverSources ranked={ranked} selected={selected} status={value} />
    {children}
  </Status.Provider>;
}

export function DiscoverStatus({ value, onChange, children, filtered=false, enabled=true }: {
  value: ProgressFilter; onChange: (value: ProgressFilter) => void; children?: ReactNode; filtered?:boolean; enabled?:boolean;
}) {
  const [open,setOpen]=useState(false);
  const trigger=React.useRef<HTMLButtonElement>(null);
  const filters=React.useId();
  const label={active:'In progress',complete:'Completed',unplayed:'Unplayed','':'All statuses'}[value];
  return <>
    <button ref={trigger} type="button" className="discover-filter-button" aria-expanded={open} aria-controls={filters}
      data-selected={!!value||filtered} aria-label={'Filter lineups' + (enabled ? ', '+label : '') + (filtered ? ', filters applied' : '')}
      onClick={()=>setOpen(!open)}>
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M2 7h5m5 0h10M2 17h11m5 0h4"/><circle cx="9.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>
      </svg>
    </button>
    <div className="discover-progress" id={filters} hidden={!open}
      onKeyDown={e=>{if(e.key==='Escape'){setOpen(false);trigger.current?.focus();}}}>
      {children}
      {enabled&&<label>
        <span className="sr-only">Game status</span>
        <select name="status" value={value} onChange={e=>onChange(parseStatus(e.target.value))}>
          <option value="">All statuses</option>
          <option value="unplayed">Unplayed</option>
          <option value="active">In progress</option>
          <option value="complete">Completed</option>
        </select>
      </label>}
    </div>
    {!open&&enabled&&value&&<button type="button" className="discover-status-chip" aria-label={'Clear status, '+label}
      onClick={()=>{onChange('');trigger.current?.focus();}}>{label} ×</button>}
  </>;
}

export function AllPick({ value, onDraw }: {value: ProgressFilter; onDraw:()=>void}) {
  const drawing=useDiscoverStatus()?.drawing;
  const disabled=value==='active'||value==='complete';
  return <>
    <button type="button" className="discover-pick" disabled={disabled} onClick={onDraw}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M2 6h4c4 0 8 12 12 12h4m-4-4 4 4-4 4M2 18h4c1 0 2-1 3-3m6-7 3-2h4m-4-4 4 4-4 4"/>
      </svg>{drawing?'Back to list':'Surprise Me'}
    </button>
    {disabled&&<span className="library-note">Choose All statuses or Unplayed to use Surprise Me.</span>}
  </>;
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

export function UnplayedList<T>({ items, pending, guest, unavailable, errorShown, community, render, id, label, paging }: {
  items: T[]; pending:boolean; guest:boolean; unavailable:boolean; errorShown:boolean; community:boolean;
  render: (item:T) => ReactNode; id:(item:T) => string; label:string;
  paging?: { limit:number; more:React.MouseEventHandler<HTMLButtonElement>; list:React.Ref<HTMLUListElement> };
}) {
  const [localLimit, setLimit] = useState(30);
  const limit = paging?.limit ?? localLimit;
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
      <ul ref={paging?.list} role="list" className="lineup-list" aria-label={label}>{items.slice(0,limit).map(render)}</ul>
      {items.length > limit && <button type="button" className="discover-reset" onClick={paging?.more ?? (() => setLimit(n => n+30))}>More lineups →</button>}
    </>)}
  </>;
}

export function ProgressNote({ pending, incomplete, count }: { pending:boolean; incomplete:boolean; count:number }) {
  return <p role="status" className="library-note">{pending ? 'Checking saved games…'
    : incomplete ? (count ? 'Showing saved matches only. ' : 'No saved matches found. ') + 'Some progress may be missing.'
    : count === 0 ? 'No matching games found.'
    : count + (count === 1 ? ' matching game' : ' matching games')}</p>;
}
