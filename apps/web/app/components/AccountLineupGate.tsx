'use client';
import React, { createContext, useContext, useEffect, useState, type JSX, type ReactNode } from 'react';
import { decodeAccountLineupContext, GUEST_LINEUP_CONTEXT, type AccountLineupContext } from '../accountGameResultsContract';
import { DailyNineLeaderboard } from './DailyNineLeaderboard';
import { AccountResultCard } from '../results/AccountGameResultsView';
import '../results/results.css';

const LineupContext = createContext<AccountLineupContext | null>(null);
export function useAccountLineupContext() { return useContext(LineupContext); }

/** Account-bound data is never rendered for an unverified new session. The
 * completed view contains verified score facts, not a fabricated game token.
 */
export function AccountLineupGate({ lineupId, initiallyGuest, children }: {
  lineupId: string; initiallyGuest: boolean; children: ReactNode;
}): JSX.Element {
  const [context, setContext] = useState<AccountLineupContext | null>(initiallyGuest ? GUEST_LINEUP_CONTEXT : null);
  const [checking, setChecking] = useState(!initiallyGuest);
  const [unavailable, setUnavailable] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active: AbortController | null = null;
    function hide() {
      active?.abort();
      active = null;
      setChecking(true);
      setUnavailable(false);
    }
    function refresh() {
      hide();
      if (document.visibilityState === 'hidden') return;
      const controller = new AbortController();
      active = controller;
      void (async () => {
        try {
          const response = await fetch('/api/account/game-context?lineupId=' + encodeURIComponent(lineupId), {
            cache: 'no-store', credentials: 'same-origin', signal: controller.signal,
          });
          if (!response.ok) throw new Error('Unavailable');
          const result = decodeAccountLineupContext(await response.json(), lineupId);
          if (!result) throw new Error('Invalid context');
          if (!controller.signal.aborted) { setContext(result); setChecking(false); }
        } catch {
          if (!controller.signal.aborted) { setContext(null); setUnavailable(true); setChecking(false); }
        }
      })();
    }
    function visibility() { if (document.visibilityState === 'visible') refresh(); else hide(); }
    function restored(event: PageTransitionEvent) { if (event.persisted) refresh(); }
    if (!initiallyGuest || retry > 0) refresh();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', refresh);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', restored);
    return () => {
      active?.abort();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restored);
    };
  }, [lineupId, initiallyGuest, retry]);

  const waiting = checking || context === null;
  return <>
    {waiting && <div className="game-shell">
      <section className="at-bat-card">
        <p role="status">{unavailable ? 'Could not verify your saved game.' : 'Opening your game…'}</p>
        {unavailable && <button type="button" className="button-secondary" onClick={() => setRetry(value => value + 1)}>Try again</button>}
      </section>
    </div>}
    {context !== null && <div hidden={waiting} inert={waiting}>
      {context.result !== null ? <div className="game-shell">
        <section className="at-bat-card">
          <h2>Already completed</h2>
          <p>This score is saved to your account.</p>
          <ul className="my-results-list scorebook-list"><AccountResultCard result={context.result} expanded /></ul>
          {context.result.lineupDate !== null && context.result.lineupNumber !== null &&
            <DailyNineLeaderboard puzzle={{ id: context.result.lineupId, puzzleDate: context.result.lineupDate,
              puzzleNumber: context.result.lineupNumber }} signedPrimary deliveryStatus="saved" />}
          <a className="button-secondary" href="/results">My Results &amp; Stats</a>
        </section>
      </div> : <LineupContext.Provider key={context.saveScope} value={context}>{children}</LineupContext.Provider>}
    </div>}
  </>;
}
