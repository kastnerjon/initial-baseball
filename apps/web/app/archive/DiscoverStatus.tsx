'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { DiscoverSources } from '../components/presentation/DiscoverSources';

export type ProgressFilter = 'active' | 'complete' | '';
const Status = createContext<{ value: ProgressFilter; change: (value:ProgressFilter) => void } | null>(null);
export function useDiscoverStatus() { return useContext(Status); }

export function useStatusSuffix() {
  const status = useDiscoverStatus()?.value;
  return status ? '&status=' + status : '';
}

// Community keeps search text private in its own history entry. Carry only
// the public status choice across source links and Back.
export function DiscoverBrowser({selected, initial, children}: {
  selected: React.ComponentProps<typeof DiscoverSources>['selected']; initial:ProgressFilter; children:React.ReactNode;
}) {
  const [value,setValue] = useState(initial);
  const local = selected === 'community' || selected === 'mine' || selected === null;
  useEffect(() => {
    if (!local) return;
    function restore() {
      const status = new URLSearchParams(location.search).get('status');
      setValue(status === 'active' || status === 'complete' ? status : '');
    }
    restore();
    window.addEventListener('popstate',restore);
    return () => window.removeEventListener('popstate',restore);
  }, [local,initial]);
  function changeLocal(next: ProgressFilter) {
    setValue(next);
    try {
      const url = new URL(location.href);
      if (next) url.searchParams.set('status',next);
      else url.searchParams.delete('status');
      history.replaceState(history.state, '', url);
    } catch { /* The current list still filters if history is restricted. */ }
  }
  return <Status.Provider value={{ value, change: local ? changeLocal : setValue }}>
    <DiscoverSources selected={selected} status={value} />
    {children}
  </Status.Provider>;
}

export function DiscoverStatus({ value, onChange }: {
  value: ProgressFilter;
  onChange: (value: ProgressFilter) => void;
}) {
  return <label className="discover-progress">
    <span className="sr-only">Game status</span>
    <select value={value} onChange={e => onChange(e.target.value as ProgressFilter)}>
      <option value="">All statuses</option>
      <option value="active">In progress</option>
      <option value="complete">Completed</option>
    </select>
  </label>;
}

export function ProgressNote({ pending, incomplete, count }: { pending:boolean; incomplete:boolean; count:number }) {
  return <p role="status" className="library-note">{pending ? 'Checking saved games…'
    : incomplete ? (count ? 'Showing saved matches only. ' : 'No saved matches found. ') + 'Some progress may be missing.'
    : count === 0 ? 'No matching games found. Unfinished games stay on the device you played on.'
    : count + (count === 1 ? ' matching game' : ' matching games')}</p>;
}
