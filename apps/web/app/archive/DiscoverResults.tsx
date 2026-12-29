'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { validCompletions, type DiscoverCompletions } from '../discoverCompletions';
import { isPrimarySignedCohort } from '../primarySignedCohort';
import { useGameLibrary } from '../useGameLibrary';
import type { ExactSavedProgressIdentity } from './browserArchiveSavedProgress';

type State = 'checking' | 'guest' | 'unavailable' | DiscoverCompletions;
const Results = createContext<{ state: State; cutoff: string | null } | null>(null);

// Mounted above the list so changing search text or reordering rows does not
// reverify a session. The server hint skips only the first cookieless visit.
export function DiscoverResults({ children, origin, cutoff, initiallyGuest }: {
  children: ReactNode; origin: string; cutoff: string | null; initiallyGuest: boolean;
}) {
  const blurred = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<{ guestHint: boolean; state: State } | null>(null);
  const state = read?.guestHint === initiallyGuest ? read.state : 'checking';
  useEffect(() => {
    if (window.location.origin !== origin) {
      // An alias cannot use account Auth. Preserve cookieless device history.
      setRead(initiallyGuest ? { guestHint: true, state: 'guest' } : null);
      return;
    }
    let pending: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout>;
    const update = (state: State) => setRead({ guestHint: initiallyGuest, state });
    function clear() {
      clearTimeout(timer);
      pending?.abort();
      pending = null;
      setRead(null);
    }
    function refresh() {
      if (blurred.current || document.visibilityState === 'hidden') { clear(); return; }
      if (pending) return;
      const controller = new AbortController();
      pending = controller;
      const signal = controller.signal;
      update('checking');
      timer = setTimeout(() => { clear(); update('unavailable'); }, 6000);
      queueMicrotask(async () => {
        if (signal.aborted) return;
        try {
          const response = await fetch('/api/account/results/discover', {
            cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal,
          });
          if (signal.aborted) return;
          const value: unknown = await response.json();
          if (signal.aborted) return;
          if (response.status === 401 && value && typeof value === 'object'
            && 'error' in value && value.error === 'authentication_required') { update('guest'); return; }
          if (!response.ok || !validCompletions(value)) throw new Error();
          update(value);
        } catch { if (!signal.aborted) update('unavailable'); }
        finally {
          if (pending === controller) { clearTimeout(timer); pending = null; }
        }
      });
    }
    // A visible background window can reconnect while another account signs in.
    // Never let a check started there satisfy the next foreground verification.
    function blur() { blurred.current = true; clear(); }
    function focus() { blurred.current = false; refresh(); }
    function restored(event: PageTransitionEvent) { if (event.persisted) focus(); }
    if (initiallyGuest && !blurred.current && !attempt && document.visibilityState !== 'hidden') update('guest');
    else refresh();
    window.addEventListener('blur', blur);
    window.addEventListener('pagehide', blur);
    window.addEventListener('pageshow', restored);
    window.addEventListener('focus', focus);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clear();
      window.removeEventListener('blur', blur);
      window.removeEventListener('pagehide', blur);
      window.removeEventListener('pageshow', restored);
      window.removeEventListener('focus', focus);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [origin, initiallyGuest, attempt]);

  return <Results.Provider value={{ state, cutoff }}>
    {state === 'unavailable' && <p role="status" className="library-note">Couldn’t check your saved results.{' '}
      <button type="button" className="discover-reset" onClick={() => setAttempt(n => n + 1)}>Try again</button></p>}
    {children}
  </Results.Provider>;
}

export function useDiscoverGames(owner?: string) {
  const context = useContext(Results);
  const state = context?.state;
  const results = typeof state === 'object' ? state : null;
  const known = state === 'guest' || !!results;
  const mismatch = owner !== undefined && known && owner !== results?.accountId;
  const games = useGameLibrary(!context || (known && !mismatch), context ? results?.accountId ?? null : owner);
  const cutoff = context?.cutoff ?? null;
  const guest = state === 'guest';
  const allowLocal = useCallback((id?: ExactSavedProgressIdentity) =>
    guest || !id || !isPrimarySignedCohort({ ...id, rulesetVersion: 'points-v4' }, cutoff), [guest, cutoff]);
  function completed(id?: ExactSavedProgressIdentity) {
    return !!id && !allowLocal(id) && !!results?.daily.some(game => game.puzzleId === id.puzzleId
      && game.puzzleDate === id.puzzleDate && game.puzzleNumber === id.puzzleNumber);
  }
  return { games, allowLocal, completed, custom: mismatch ? undefined : results?.custom, mismatch };
}
