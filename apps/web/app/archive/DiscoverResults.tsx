'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { BrowserCompletedGameHistory } from '../browserCompletedGameHistory';
import { useDiscoverStatus } from './DiscoverStatus';
import { FIRST_SYNCED_DAILY, validCompletions, type DiscoverCompletions } from '../discoverCompletions';
import { isPrimarySignedCohort } from '../primarySignedCohort';
import { mergeGameProgress } from '../gameLibrary';
import { useLibrarySnapshot } from '../useGameLibrary';
import type { ExactSavedProgressIdentity } from './browserArchiveSavedProgress';

type State = 'checking' | 'guest' | 'unavailable' | 'wrong-site' | DiscoverCompletions;
type Cutover = string | null | false; // Disabled (null) and invalid (false) must never share the guest fallback.
const Results = createContext<{ state: State; cutoff: Cutover } | null>(null);

// A single React flush can mount both Today and Discover. Batch only that
// turn's reads, with independent cancellation and no retained session cache.
type Subscriber = { verify: boolean; signal: AbortSignal; update: (state: State) => void };
let batch: Subscriber[] = [];
async function readBatch() {
  const readers = batch.filter(item => !item.signal.aborted);
  batch = [];
  if (!readers.length) return;
  const controller = new AbortController();
  function abort() {
    if (readers.every(item => item.signal.aborted)) controller.abort();
  }
  readers.forEach(item => item.signal.addEventListener('abort', abort));
  let state: State = 'unavailable';
  try {
    const response = await fetch('/api/account/results/discover', {
      ...(readers.some(item => item.verify) ? { headers: { 'x-ib-discover-unplayed': '1' } } : {}),
      cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal: controller.signal,
    });
    const value: unknown = await response.json();
    if (response.status === 401 && value && typeof value === 'object'
        && 'error' in value && value.error === 'authentication_required') state = 'guest';
    else if (response.ok && validCompletions(value)) state = value;
  } catch { /* Treat failed verification as unavailable, never guest. */ }
  for (const item of readers) {
    item.signal.removeEventListener('abort', abort);
    if (!item.signal.aborted) item.update(state);
  }
}

// Browsers can drain microtasks between native listeners. Notify both surfaces
// from one listener so the same event enters one batch, with no cached reply.
type SessionListener = (event: Event) => void;
const sessions = new Set<SessionListener>();
function notifySessions(event: Event) {
  sessions.forEach(listener => listener(event));
}
const events = ['blur', 'pagehide', 'pageshow', 'focus', 'online'] as const;
function observeSession(listener: SessionListener) {
  if (!sessions.size) {
    for (const name of events) window.addEventListener(name, notifySessions);
    document.addEventListener('visibilitychange', notifySessions);
  }
  sessions.add(listener);
  return () => {
    sessions.delete(listener);
    if (!sessions.size) {
      for (const name of events) window.removeEventListener(name, notifySessions);
      document.removeEventListener('visibilitychange', notifySessions);
    }
  };
}

// Mounted above the list so changing search text or reordering rows does not
// reverify a session. The server hint skips only the first cookieless visit.
export function DiscoverResults({ children, origin, cutoff, initiallyGuest, navigation = false, refreshKey }: {
  children: ReactNode; origin: string; cutoff: Cutover; initiallyGuest: boolean; navigation?: boolean; refreshKey?: string;
}) {
  const blurred = useRef(false);
  const checked = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const selection = useDiscoverStatus();
  const verify = !!selection && !selection.mine && (selection.drawing || selection.value === 'unplayed');
  const [read, setRead] = useState<{ verify: boolean; guestHint: boolean; state: State } | null>(null);
  const state = cutoff === false ? 'unavailable' : read?.guestHint === initiallyGuest && read.verify === verify ? read.state : 'checking';
  useEffect(() => {
    if (cutoff === false) return;
    if (window.location.origin !== origin) {
      // An alias cannot use account Auth. Preserve cookieless device history.
      setRead({ verify, guestHint: initiallyGuest, state: initiallyGuest && !verify ? 'guest' : 'wrong-site' });
      return;
    }
    let pending: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout>;
    const update = (state: State) => setRead({ verify, guestHint: initiallyGuest, state });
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
      checked.current = true;
      const signal = controller.signal;
      update('checking');
      timer = setTimeout(() => { clear(); update('unavailable'); }, 6000);
      if (!batch.length) queueMicrotask(readBatch);
      batch.push({ verify, signal, update: state => {
        clearTimeout(timer);
        pending = null;
        update(state);
      } });
    }
    // A visible background window can reconnect while another account signs in.
    // Never let a check started there satisfy the next foreground verification.
    const stop = observeSession(event => {
      if (event.type === 'blur' || event.type === 'pagehide') {
        blurred.current = true;
        clear();
        return;
      }
      if (event.type === 'pageshow') {
        if (!(event as PageTransitionEvent).persisted) return;
        blurred.current = false;
      }
      if (event.type === 'focus') {
        // A page can also mount unfocused, without ever receiving blur.
        blurred.current = false;
        clear();
      }
      refresh();
    });
    if (!verify && !checked.current && initiallyGuest && !blurred.current && !attempt && document.visibilityState !== 'hidden') update('guest');
    else refresh();
    return () => {
      stop();
      clear();
    };
  }, [origin, initiallyGuest, cutoff, attempt, verify, refreshKey]);

  if (navigation) return <Results.Provider value={{ state, cutoff }}>{children}</Results.Provider>;
  return <Results.Provider value={{ state, cutoff }}>
    {state === 'wrong-site' && <p role="status" className="library-note">To check saved results,{' '}
      <a href={origin + '/archive'} rel="noreferrer">open Discover on the main site</a>.</p>}
    {state === 'unavailable' && <p role="status" className="library-note">Couldn’t check your saved results.{' '}
      <button type="button" className="discover-reset" onClick={() => cutoff === false ? window.location.reload() : setAttempt(n => n + 1)}>Try again</button></p>}
    {typeof state === 'object' && state.active === null && <p role="status" className="library-note">
      Some games in progress may be missing.{' '}
      <button type="button" className="discover-reset" onClick={() => setAttempt(n => n + 1)}>Try again</button>
    </p>}
    {children}
  </Results.Provider>;
}

export function useDiscoverGames(owner?: string) {
  const context = useContext(Results);
  const state = context?.state;
  const results = typeof state === 'object' ? state : null;
  const known = state === 'guest' || !!results;
  const mismatch = owner !== undefined && known && owner !== results?.accountId;
  const snapshot = useLibrarySnapshot(!context || (known && !mismatch), context ? results?.accountId ?? null : owner);
  const cutoff = context?.cutoff ?? null;
  const guest = state === 'guest';
  const allowLocal = useCallback((id?: ExactSavedProgressIdentity) =>
    cutoff !== false && (guest || !id || !isPrimarySignedCohort({ ...id, rulesetVersion: 'points-v4' }, cutoff)), [guest, cutoff]);
  function completed(id?: ExactSavedProgressIdentity) {
    return !!id && !allowLocal(id) && !!results?.daily.some(game => game.puzzleId === id.puzzleId
      && game.puzzleDate === id.puzzleDate && game.puzzleNumber === id.puzzleNumber);
  }
  const games = snapshot && !mismatch ? mergeGameProgress(snapshot.list, results) : [];
  const progress = {
    pending: state === 'checking' || (known && !mismatch && !snapshot),
    incomplete: !known || mismatch || !snapshot || results?.active === null
      || (snapshot.incomplete && !(snapshot.absent && Array.isArray(results?.active))),
    readable: known && !mismatch && !!snapshot && (!snapshot.incomplete || !!snapshot.absent)
      && (guest || Array.isArray(results?.active)),
    known: known && !mismatch,
    guest, cutoff,
  };
  function customStatus(id: string, history?: BrowserCompletedGameHistory | null) {
    if (!progress.known) return null;
    const hint = games.find(g => g.id === id && g.date === null);
    const recorded = guest && history?.status === 'ready' && history.games.some(game =>
      game.mode === 'Custom' && game.puzzleId === id && game.rulesetVersion === 'points-v4');
    if (recorded || results?.custom.includes(id) || hint?.state === 'complete') return 'complete';
    return hint?.state === 'active' ? 'active' : null;
  }
  // Absence of shortcuts alone is never sufficient. Missing is different
  // from corrupt, ambiguous or capped when the exact stores can be read.
  const readable = known && !mismatch && snapshot && (!snapshot.incomplete || snapshot.absent);
  const evidence = results && Array.isArray(results.active) ? results.unplayed : undefined;
  const scope = readable ? guest ? 'guest' : evidence?.saveScope : undefined;
  function unplayedDaily(id: ExactSavedProgressIdentity) {
    if (!scope || games.some(g => g.id === id.puzzleId)) return false;
    if (guest) return true; // Caller also requires exact, empty device state.
    return id.puzzleDate >= FIRST_SYNCED_DAILY && !allowLocal(id) && !!evidence?.startedDaily
      && !evidence.startedDaily.includes(id.puzzleId) && !results?.daily.some(item => item.puzzleId === id.puzzleId);
  }
  function unplayedCustom(id: string) {
    return !!scope && !!evidence?.availableCustom?.includes(id) && !customStatus(id)
      && !games.some(g => g.id === id);
  }
  const unplayed = { scope, daily: unplayedDaily, custom: unplayedCustom,
    errorShown: state === 'wrong-site' || state === 'unavailable' || results?.active === null,
    dailyMissing: !scope || (!guest && !evidence?.startedDaily),
    customMissing: !scope || (!guest && !evidence?.availableCustom) };
  return { remoteActive: mismatch ? undefined : results?.active, localGames: mismatch ? undefined : snapshot?.list,
    accountId: results?.accountId ?? null, unplayed, games, progress, customStatus, allowLocal, completed,
    custom: mismatch ? undefined : results?.custom, mismatch };
}
