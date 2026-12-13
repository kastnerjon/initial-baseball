import { useEffect } from 'react';
import type { DailyGameState } from '@initial-baseball/shared';
import { rememberCompletedEdition } from './browserCompletedGameHistory';

export function useCompletedEditionHistory(title: string | undefined, game: DailyGameState | null) {
  useEffect(() => {
    if (!title || !game) return;
    try { rememberCompletedEdition(globalThis.localStorage, title, game); }
    catch { /* Browser history is optional. The signed scorecard remains authoritative. */ }
  }, [title, game]);
}
