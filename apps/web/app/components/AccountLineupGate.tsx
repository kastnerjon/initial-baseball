'use client';
import React, { createContext, useContext, useCallback, useEffect, useRef, useState, type JSX, type ReactNode } from 'react';
import { decodeAccountLineupContext, GUEST_LINEUP_CONTEXT, type AccountLineupContext } from '../accountGameResultsContract';
import { DailyNineLeaderboard } from './DailyNineLeaderboard';
import { AccountResultCard } from '../results/AccountGameResultsView';
import { fetchPrimaryAccountResume } from '../primaryAccountResume';

const LineupContext = createContext<AccountLineupContext | null>(null);
export function useAccountLineupContext() { return useContext(LineupContext); }
const RefreshContext = createContext<(() => void) | null>(null);
export function useAccountLineupRefresh() { return useContext(RefreshContext); }

/** Account-bound data is never rendered for an unverified new session. The
 * completed view contains verified score facts, not a fabricated game token.
 */
export function AccountLineupGate({ lineupId, initiallyGuest, children, restoreCompleted = false }: {
  lineupId: string; initiallyGuest: boolean; children: ReactNode; restoreCompleted?: boolean;
}): JSX.Element {
  const [context, setContext] = useState<AccountLineupContext | null>(initiallyGuest ? GUEST_LINEUP_CONTEXT : null);
  const verifiedContext = useRef(context);
  const [checking, setChecking] = useState(!initiallyGuest);
  const [unavailable, setUnavailable] = useState(false);
  const [retry, setRetry] = useState(0);
  const [focusTrace, setFocusTrace] = useState<string[]>([]);
  const [verifiedRetry, setVerifiedRetry] = useState(0);
  const requestRefresh = useCallback(() => setRetry(value => value + 1), []);
  useEffect(() => {
    const traceEnabled = window.location.origin
      === 'https://initial-baseball-web-git-qa-officia-2a5bf9-kastnerjons-projects.vercel.app'
      && lineupId.startsWith('custom-lineup-v2-')
      && new URLSearchParams(window.location.search).get('qa-focus-trace') === '1';
    const traceKey = 'ib:qa-custom-focus-trace';
    let events: string[] = [];
    if (traceEnabled) {
      try {
        const saved: unknown = JSON.parse(sessionStorage.getItem(traceKey) ?? '[]');
        if (Array.isArray(saved)) {
          events = saved.filter((event): event is string => typeof event === 'string' && /^[a-z -]{1,24}$/.test(event)).slice(-12);
        }
      } catch { /* Diagnostics still work without storage. */ }
    }
    function trace(event: string) {
      if (!traceEnabled) return;
      events = [...events, event].slice(-12);
      try { sessionStorage.setItem(traceKey, JSON.stringify(events)); } catch { /* optional history */ }
      setFocusTrace(events);
    }
    if (traceEnabled) {
      try {
        const documentStart = String(performance.timeOrigin);
        if (sessionStorage.getItem(traceKey + ':document') !== documentStart) {
          sessionStorage.setItem(traceKey + ':document', documentStart);
          trace('new document');
        }
      } catch { /* optional navigation detection */ }
    }
    trace('gate effect');
    let active: AbortController | null = null;
    let departed = false;
    let tappedGuessField: Element | null = null;
    let guessTapUntil = 0;
    const guessInput = '[data-lineup-guess-input]';
    function cancel() {
      active?.abort();
      active = null;
    }
    function leave() {
      departed = true;
      tappedGuessField = null;
      guessTapUntil = 0;
      cancel();
    }
    function blockGame() {
      setChecking(verifiedContext.current?.saveScope !== 'guest');
      setUnavailable(false);
    }
    function hide() {
      leave();
      blockGame();
    }
    function refresh(keepEditing = false) {
      if (document.visibilityState === 'hidden') { hide(); return; }
      // A real foreground transition always blocks account content, even if
      // an incidental focus event already started the request.
      if (!keepEditing) blockGame();
      if (active !== null) return;
      const controller = new AbortController();
      active = controller;
      trace(keepEditing ? 'check editing' : 'check blocking');
      void (async () => {
        try {
          const readContext = async () => {
            const response = await fetch('/api/account/game-context?lineupId=' + encodeURIComponent(lineupId), {
              cache: 'no-store', credentials: 'same-origin', signal: controller.signal,
            });
            if (!response.ok) throw new Error('Unavailable');
            const result = decodeAccountLineupContext(await response.json(), lineupId);
            if (!result) throw new Error('Invalid context');
            return result;
          };
          const observed = await readContext();
          let result: AccountLineupContext = observed;
          if (observed.primaryCheckpoint?.kind === 'terminal') {
            const resumed = await fetchPrimaryAccountResume(observed,lineupId,controller.signal);
            if (resumed.kind === 'completed') {
              const recovered = await readContext();
              if (recovered.accountId !== observed.accountId || !recovered.result) throw new Error('Result unavailable');
              result = recovered;
            } else throw new Error('Checkpoint unavailable');
          }
          if (!controller.signal.aborted) {
            verifiedContext.current = result;
            departed = false;
            trace('check success');
            setContext(result); setVerifiedRetry(retry); setChecking(false); setUnavailable(false);
          }
        } catch {
          if (!controller.signal.aborted) {
            trace('check error');
            // Never downgrade an unknown or account-owned session to guest.
            // A known guest may retain only its existing device-local display;
            // every gameplay mutation still has the server stale-account fence.
            if (verifiedContext.current?.saveScope !== 'guest') {
              verifiedContext.current = null;
              setContext(null);
            }
            setUnavailable(true); setChecking(false);
          }
        } finally {
          if (active === controller) active = null;
        }
      })();
    }
    function rememberGuessTap(event: PointerEvent) {
      if (event.target instanceof Element && event.target.matches(guessInput)) {
        trace('guess tap');
        tappedGuessField = event.target;
        guessTapUntil = performance.now() + 500;
      }
    }
    function focus() {
      // Mobile keyboard focus can accompany tapping the guess field while the
      // same verified game stays in the foreground. Keep the field mounted
      // and editable while checking. A real departure or completed view
      // always follows the usual blocking verification path.
      const keepEditing = !departed && lineupId.startsWith('custom-lineup-v2-')
        && verifiedContext.current !== null && verifiedContext.current.saveScope !== 'guest'
        && verifiedContext.current.result === null
        && (document.activeElement?.matches(guessInput) || (tappedGuessField?.isConnected && performance.now() < guessTapUntil));
      departed = false;
      tappedGuessField = null;
      guessTapUntil = 0;
      trace(keepEditing ? 'focus editing' : 'focus blocking');
      refresh(Boolean(keepEditing));
    }
    function visibility() {
      if (document.visibilityState === 'visible') {
        trace('became visible'); refresh();
      } else {
        trace('became hidden'); hide();
      }
    }
    function blur() { trace('window blur'); leave(); }
    function pageHidden() { trace('page hide'); hide(); }
    function reconnect() { trace('online'); leave(); refresh(); }
    function restored(event: PageTransitionEvent) {
      if (event.persisted) { trace('history return'); reconnect(); }
    }
    if (!initiallyGuest || retry > 0) refresh();
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('pointerdown', rememberGuessTap, true);
    window.addEventListener('focus', focus);
    window.addEventListener('blur', blur);
    window.addEventListener('online', reconnect);
    window.addEventListener('pagehide', pageHidden);
    window.addEventListener('pageshow', restored);
    return () => {
      cancel();
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('pointerdown', rememberGuessTap, true);
      window.removeEventListener('focus', focus);
      window.removeEventListener('blur', blur);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('pagehide', pageHidden);
      window.removeEventListener('pageshow', restored);
    };
  }, [lineupId, initiallyGuest, retry]);

  const waiting = checking || context === null;
  const checkpoint = context?.primaryCheckpoint ?? context?.customCheckpoint;
  const gameKey = (context?.saveScope ?? '') + (checkpoint ? ':' + checkpoint.attemptId + ':' + checkpoint.revision : '') + ':' + verifiedRetry;
  return <>
    {focusTrace.length > 0 && <aside aria-label="QA focus trace" style={{
      position: 'fixed', top: 80, right: 6, zIndex: 1000, maxWidth: 220,
      padding: 6, background: '#fff', color: '#14271f', font: '12px monospace', pointerEvents: 'none',
    }}><strong>QA focus trace</strong><div>{focusTrace.join(' / ')}</div></aside>}
    {waiting && <div className="game-shell">
      <section className="at-bat-card">
        <p role="status">{unavailable ? 'Could not verify your saved game.' : 'Opening your game…'}</p>
        {unavailable && <button type="button" className="button-secondary" onClick={() => setRetry(value => value + 1)}>Try again</button>}
      </section>
    </div>}
    {!waiting && unavailable && context?.saveScope === 'guest' && <p role="status">Account check unavailable. Your guest game is still available. <button type="button" className="button-secondary" onClick={() => setRetry(value => value + 1)}>Try again</button></p>}
    {context !== null && <div hidden={waiting} inert={waiting}>
      {context.primaryCheckpoint?.kind === 'expired' ? <div className="game-shell"><section className="at-bat-card">
        <h2>Game expired</h2><p>This Daily’s 30-day play window has ended. Your saved progress is preserved.</p>
        <a className="button-secondary" href="/">Play today’s Daily</a>
      </section></div> : context.result !== null && !restoreCompleted ? <div className="game-shell">
        <section className="at-bat-card">
          <h2>Already completed</h2>
          <p>This score is saved to your account.</p>
          <ul className="my-results-list scorebook-list"><AccountResultCard result={context.result} expanded /></ul>
          {context.result.lineupDate !== null && context.result.lineupNumber !== null &&
            <DailyNineLeaderboard puzzle={{ id: context.result.lineupId, puzzleDate: context.result.lineupDate,
              puzzleNumber: context.result.lineupNumber }} signedPrimary expectedAccountId={context.accountId} deliveryStatus={context.result.populationAdmitted ? "saved" : "private"} />}
          <a className="button-secondary" href="/results">My Results &amp; Stats</a>
        </section>
      </div> : <RefreshContext.Provider value={requestRefresh}><LineupContext.Provider key={gameKey} value={context}>{children}</LineupContext.Provider></RefreshContext.Provider>}
    </div>}
  </>;
}
