'use client';
import { useEffect, useState } from 'react';
import { readHistoryAccount } from './accountGameResultsClient';
import { changed, hasAccountHints, readLibrarySnapshot, rememberGame, type LibraryGame } from './gameLibrary';

export function useGameEntry(owner: string|null, entry: LibraryGame|null) {
  const serialized = entry && JSON.stringify(entry);
  useEffect(() => {
    if (serialized) rememberGame(owner,JSON.parse(serialized) as LibraryGame);
  },[owner,serialized]);
}

// A known owner comes from the existing verified history response. Catalogs
// resolve identity once for the list only when there is private local progress.
export function useGameLibrary(enabled:boolean, owner?:string|null) {
  return useLibrarySnapshot(enabled,owner)?.list ?? [];
}
export function useLibrarySnapshot(enabled:boolean, owner?:string|null) {
  const [rows,setRows] = useState<({owner:string|null|undefined} & ReturnType<typeof readLibrarySnapshot>) | null>(null);
  useEffect(()=>{
    if (!enabled) { setRows(null); return; }
    let pending:AbortController|null=null;
    function clear() { pending?.abort(); pending=null; setRows(null); }
    function refresh() {
      if (document.visibilityState==='hidden') { clear(); return; }
      if (pending) return;
      if (owner !== undefined || !hasAccountHints()) {
        setRows({owner,...readLibrarySnapshot(owner ?? null)}); return;
      }
      setRows(null);
      const controller=new AbortController();
      pending=controller;
      void readHistoryAccount(controller.signal).then(id=>{
        if (!controller.signal.aborted) setRows({owner,...readLibrarySnapshot(id)});
      }).catch(()=>{}).finally(()=>{if(pending===controller) pending=null;});
    }
    function storage(e:StorageEvent) { if (!e.key || e.key.startsWith('ib:my-games:')) refresh(); }
    function restored(e:PageTransitionEvent) { if(e.persisted) refresh(); }
    refresh();
    window.addEventListener('storage',storage);
    window.addEventListener(changed,refresh);
    window.addEventListener('pagehide',clear);
    window.addEventListener('pageshow',restored);
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    if (owner===undefined) window.addEventListener('blur',clear);
    return ()=>{
      pending?.abort();
      window.removeEventListener('storage',storage);
      window.removeEventListener(changed,refresh);
      window.removeEventListener('pagehide',clear);
      window.removeEventListener('pageshow',restored);
      window.removeEventListener('focus',refresh);
      window.removeEventListener('blur',clear);
      document.removeEventListener('visibilitychange',refresh);
    };
  },[enabled,owner]);
  return enabled && rows && rows.owner===owner ? rows : null;
}
