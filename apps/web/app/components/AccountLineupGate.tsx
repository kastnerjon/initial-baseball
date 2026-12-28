'use client';
import { useGameEntry } from '../useGameLibrary';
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
  const board = useRef<HTMLDivElement>(null);
  const verifiedContext = useRef(context);
  const [checking, setChecking] = useState(!initiallyGuest);
  const [unavailable, setUnavailable] = useState(false);
  const [retry, setRetry] = useState(0);
  const [verifiedRetry, setVerifiedRetry] = useState(0);
  const requestRefresh = useCallback(() => setRetry(value => value + 1), []);
  useEffect(() => {
    let active: AbortController | null = null;
    let departed = false;
    let blurred = false;
    let tap: { control: Element; until: number } | null = null;
    const guessInput = '[data-lineup-guess-input]';
    function cancel() {
      active?.abort();
      active = null;
    }
    function leave() {
      departed = true;
      blurWindow();
    }
    function blurWindow() {
      blurred = true;
      clearTap();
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
    function refresh(keepPlaying = false) {
      if (document.visibilityState === 'hidden') { hide(); return; }
      // A real foreground transition always blocks account content, even if
      // an incidental focus event already started the request.
      if (!keepPlaying) blockGame();
      if (active !== null) return;
      const controller = new AbortController();
      active = controller;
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
            setContext(result); setVerifiedRetry(retry); setChecking(false); setUnavailable(false);
          }
        } catch {
          if (!controller.signal.aborted) {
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
    function clearTap() { tap = null; }
    function rememberTap(event: PointerEvent) {
      clearTap();
      const target = event.target;
      if (!(target instanceof Element) || !board.current?.contains(target) || board.current.hidden) return;
      const control = target.closest('button, summary, input, label');
      if (!control || control.matches(':disabled, [aria-disabled="true"]')) return;
      if (!control.matches(guessInput) && !control.closest('[data-active-lineup]')) return;
      tap = { control, until: performance.now() + 500 };
    }
    function focus() {
      // Mobile focus can land between pointerdown and click. Making the board
      // inert here drops the click. Keep verifying, never replay the action.
      // Blur invalidates the gesture. Only the Custom keyboard path may use
      // retained input focus, and never after blur or a real departure.
      const freshTap = tap !== null && performance.now() < tap.until
        && board.current?.contains(tap.control) && !tap.control.matches(':disabled, [aria-disabled="true"]');
      const editing = !blurred && lineupId.startsWith('custom-lineup-v2-')
        && board.current?.contains(document.activeElement) && document.activeElement?.matches(guessInput);
      const keepPlaying = !departed && verifiedContext.current !== null
        && verifiedContext.current.saveScope !== 'guest' && verifiedContext.current.result === null
        && (freshTap || editing);
      blurred = false;
      refresh(Boolean(keepPlaying));
    }
    function visibility() { if (document.visibilityState === 'visible') refresh(); else hide(); }
    function reconnect() { leave(); refresh(); }
    function restored(event: PageTransitionEvent) { if (event.persisted) reconnect(); }
    if (!initiallyGuest || retry > 0) refresh();
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('pointerdown', rememberTap, true);
    document.addEventListener('pointercancel', clearTap, true);
    document.addEventListener('click', clearTap, true);
    window.addEventListener('focus', focus);
    window.addEventListener('blur', blurWindow);
    window.addEventListener('online', reconnect);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', restored);
    return () => {
      cancel();
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('pointerdown', rememberTap, true);
      document.removeEventListener('pointercancel', clearTap, true);
      document.removeEventListener('click', clearTap, true);
      window.removeEventListener('focus', focus);
      window.removeEventListener('blur', blurWindow);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restored);
    };
  }, [lineupId, initiallyGuest, retry]);

  const waiting = checking || context === null;
  const checkpoint = context?.primaryCheckpoint ?? context?.customCheckpoint;
  const saved = context?.result;
  useGameEntry(context?.accountId ?? null, saved && saved.lineupId === lineupId && !checking ? {
    id:lineupId, date:saved.lineupDate, title:saved.lineupTitle, state:'complete',
    at:saved.lineupLength, total:saved.lineupLength,
  } : null);
  const gameKey = (context?.saveScope ?? '') + (checkpoint ? ':' + checkpoint.attemptId + ':' + checkpoint.revision : '') + ':' + verifiedRetry;
  return <>
    {waiting && <div className="game-shell">
      <section className="at-bat-card">
        <p role="status">{unavailable ? 'Could not verify your saved game.' : 'Opening your game…'}</p>
        {unavailable && <button type="button" className="button-secondary" onClick={() => setRetry(value => value + 1)}>Try again</button>}
      </section>
    </div>}
    {!waiting && unavailable && context?.saveScope === 'guest' && <p role="status">Account check unavailable. Your guest game is still available. <button type="button" className="button-secondary" onClick={() => setRetry(value => value + 1)}>Try again</button></p>}
    {context !== null && <div ref={board} hidden={waiting} inert={waiting}>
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
