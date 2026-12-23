'use client';
import { useEffect, useRef, useState } from 'react';
import { AccountHistoryError, readAccountHistoryPage, readHistoryAccount } from '../accountGameResultsClient';
import type { AccountGameResultsPage } from '../accountGameResultsContract';

type Ready = { kind: 'ready'; accountId: string; page: AccountGameResultsPage };
export type AccountHistoryState = Ready | { kind: 'checking' | 'guest' | 'unavailable' | 'account_changed' };

/** Private rows only live in memory; never reuse a different account's
 * cursor/results, and clear them before visibility/session re-verification. */
export function useAccountGameHistory(enabled: boolean) {
  const [state, setState] = useState<AccountHistoryState>({ kind: 'checking' });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState(false);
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
      if (accountId === null) { setState({ kind: 'guest' }); return; }
      const page = await readAccountHistoryPage(accountId, null, controller.signal);
      if (!controller.signal.aborted) setState({ kind: 'ready', accountId, page });
    } catch (error) {
      if (!controller.signal.aborted) setState({ kind: error instanceof AccountHistoryError ? error.kind : 'unavailable' });
    }
  }

  useEffect(() => {
    if (!enabled) return;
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
    window.addEventListener('focus', focus);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', restored);
    return () => {
      cancel();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('focus', focus);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restored);
    };
  }, [enabled]);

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
      setState({ kind: 'ready', accountId: current.accountId, page: {
        results: [...current.page.results, ...next.results.filter(item => !seen.has(item.resultKey))],
        nextCursor: next.nextCursor,
        // Empty older page does not carry aggregates. New completions may have
        // appeared during paging; refresh obtains a fresh first-page snapshot.
        stats: next.results.length === 0 ? current.page.stats : next.stats,
      } });
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof AccountHistoryError && error.kind === 'account_changed') {
          setState({ kind: 'account_changed' });
        } else setOlderError(true);
      }
    } finally {
      if (!controller.signal.aborted) setLoadingOlder(false);
    }
  }
  return { state, loadingOlder, olderError, loadOlder, refresh };
}
