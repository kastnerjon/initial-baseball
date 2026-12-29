import { useEffect, useState } from 'react';
import type { PlayerSearchResult } from '@initial-baseball/engine';

type Context = 'guess' | 'lineup';
type Reply = {
  context: Context;
  query: string;
  attempt: number;
  results: PlayerSearchResult[] | null;
};

function validRow(row: PlayerSearchResult) {
  return row && typeof row.playerId === 'string' && row.playerId.length > 0
    && typeof row.displayName === 'string' && row.displayName.trim().length > 0
    && (row.metadata?.teamsDisplay == null || typeof row.metadata.teamsDisplay === 'string')
    && [row.metadata?.firstYear, row.metadata?.lastYear].every(year => year == null || Number.isInteger(year));
}

/** One lookup lifecycle. Selection, lineup ordering and hints stay with their callers. */
export function usePlayerSearch(input: string, context: Context) {
  const query = input.trim();
  const lineup = context === 'lineup';
  const enabled = query.length >= (lineup ? 2 : 1) && query.length <= 100;
  const [attempt, setAttempt] = useState(0);
  const [reply, setReply] = useState<Reply | null>(null);

  useEffect(() => {
    setReply(null);
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(async () => {
      const failed = { context, query, attempt, results: null };
      deadline = setTimeout(() => {
        controller.abort();
        setReply(failed);
      }, 10000);
      try {
        // Only simple short inputs have an identical, prebuilt public response.
        // A retry switches this mounted picker back to the original endpoint.
        const prebuilt = process.env.NODE_ENV !== 'development' && attempt === 0 && /^[A-Za-z]{1,2}$/.test(query);
        const path = prebuilt ? '/player-suggestions/v1-' + context + '-' + query.toLowerCase() + '.json'
          : '/api/players/search' + (lineup ? '?context=lineup&q=' : '?q=') + encodeURIComponent(query);
        const response = await fetch(path, {
          signal, credentials: 'same-origin', ...(prebuilt ? { cache: 'no-store' } : {}),
        });
        if (!response.ok) throw new Error('Search unavailable');
        const payload = await response.json() as { results?: PlayerSearchResult[] } | null;
        if (!Array.isArray(payload?.results) || !payload.results.every(validRow)) {
          throw new Error('Invalid player results');
        }
        if (!signal.aborted) setReply({ context, query, attempt, results: payload.results.slice(0, lineup ? 10 : 5) });
      } catch {
        if (!signal.aborted) setReply(failed);
      } finally {
        clearTimeout(deadline);
      }
    }, lineup ? 80 : 120);
    return () => { clearTimeout(timer); clearTimeout(deadline); controller.abort(); };
  }, [attempt, context, enabled, lineup, query]);

  // Suppress a previous match even during the render before effect cleanup.
  const current = enabled && reply?.query === query && reply.attempt === attempt && reply.context === context ? reply : null;
  return {
    enabled,
    busy: enabled && !current,
    error: current?.results === null,
    results: current?.results ?? [],
    retry: () => { if (current?.results === null) setAttempt(value => value + 1); },
  };
}
