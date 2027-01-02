'use client';
import { useEffect, useRef, useState } from 'react';
import { type HistoryPage, AccountHistoryError, readAccountHistoryPage, readHistoryAccount } from '../accountGameResultsClient';
import { decodeAccountLineupContext, type AccountGameResult } from '../accountGameResultsContract';
import { newGameView } from './gameViewMemory';
import type { DailyResultSelection } from '../dailyResultNavigation';

type GameView = ReturnType<typeof newGameView>;
type Ready = { kind: 'ready'; accountId: string; page: HistoryPage; view: GameView };
export type AccountHistoryState = Ready | { kind: 'selected'; result: AccountGameResult | null } | { kind: 'guest'; view: GameView } | { kind: 'checking' | 'unavailable' | 'account_changed' };

/** Private rows only live in memory; never reuse a different account's
 * cursor/results, and clear them before visibility/session re-verification. */
export function useAccountGameHistory(enabled: boolean, selection: DailyResultSelection | null = null) {
  const [state, setState] = useState<AccountHistoryState>({ kind: 'checking' });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState(false);
  const memory = useRef<{ owner: string | null; view: GameView } | null>(null);
  const active = useRef<AbortController | null>(null);

  function cancel() {
    active.current?.abort();
    active.current = null;
  }
  async function refresh() {
    cancel();
    setState({ kind: 'checking' });
    setLoadingOlder(false);
    setOlderError(false);
    if (!enabled || document.visibilityState === 'hidden') return;
    const controller = new AbortController();
    active.current = controller;
    try {
      const accountId = await readHistoryAccount(controller.signal);
      if (controller.signal.aborted) return;
      if (memory.current?.owner !== accountId || selection) {
        memory.current = { owner: accountId, view: newGameView() };
      }
      const { view } = memory.current;
      if (accountId === null) { setState({ kind: 'guest', view }); return; }
      if (selection !== null) {
        const response = await fetch('/api/account/game-context?lineupId=' + encodeURIComponent(selection.puzzleId),
          { cache: 'no-store', credentials: 'same-origin', signal: controller.signal });
        if (!response.ok) throw new Error('Unavailable');
        const context = decodeAccountLineupContext(await response.json(), selection.puzzleId);
        if (!context || context.accountId !== accountId) {
          if (!controller.signal.aborted) setState({ kind: 'account_changed' });
          return;
        }
        const result = context.result;
        if (result && (result.lineupDate !== selection.puzzleDate || result.lineupNumber !== selection.puzzleNumber)) {
          throw new Error('Wrong lineup');
        }
        if (!controller.signal.aborted) setState({ kind: 'selected', result });
        return;
      }
      const page = await readAccountHistoryPage(accountId, null, controller.signal);
      if (!controller.signal.aborted) setState({ kind: 'ready', accountId, page, view });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof AccountHistoryError && error.kind === 'account_changed') memory.current = null;
      setState({ kind: error instanceof AccountHistoryError ? error.kind : 'unavailable' });
    }
  }

  useEffect(() => {
    if (!enabled) { memory.current = null; return; }
    function hide() {
      cancel();
      setState({ kind: 'checking' });
      setLoadingOlder(false);
      setOlderError(false);
    }
    function visibility() { if (document.visibilityState === 'visible') void refresh(); else hide(); }
    function restored(event: PageTransitionEvent) { if (event.persisted) void refresh(); }
    function focus() { void refresh(); }
    void refresh();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('blur', hide);
    window.addEventListener('focus', focus);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', restored);
    return () => {
      cancel();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('blur', hide);
      window.removeEventListener('focus', focus);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restored);
    };
  }, [enabled, selection?.puzzleId, selection?.puzzleDate, selection?.puzzleNumber]);

  async function loadOlder() {
    if (!enabled || state.kind !== 'ready' || state.page.nextCursor === null || loadingOlder) return;
    const current = state;
    cancel();
    const controller = new AbortController();
    active.current = controller;
    setLoadingOlder(true);
    setOlderError(false);
    try {
      const next = await readAccountHistoryPage(current.accountId, current.page.nextCursor, controller.signal);
      if (controller.signal.aborted) return;
      const seen = new Set(current.page.results.map(item => item.resultKey));
      if (next.nextCursor !== null && next.nextCursor === current.page.nextCursor) throw new Error('Invalid cursor');
      const results = [...current.page.results, ...next.results.filter(item => !seen.has(item.resultKey))];
      // A numeric bound for restoration. Never carry a cursor across verifications.
      current.view.accountDepth = next.nextCursor === null
        ? results.length : Math.max(current.view.accountDepth, results.length);
      setState({ kind: 'ready', accountId: current.accountId, view: current.view, page: {
        ...current.page,
        results,
        nextCursor: next.nextCursor,
        // Empty older page does not carry aggregates. New completions may have
        // appeared during paging; refresh obtains a fresh first-page snapshot.
        stats: next.results.length === 0 ? current.page.stats : next.stats,
      } });
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof AccountHistoryError && error.kind === 'account_changed') {
          memory.current = null;
          setState({ kind: 'account_changed' });
        } else setOlderError(true);
      }
    } finally {
      if (!controller.signal.aborted) setLoadingOlder(false);
    }
  }
  return { state, loadingOlder, olderError, loadOlder, refresh };
}
