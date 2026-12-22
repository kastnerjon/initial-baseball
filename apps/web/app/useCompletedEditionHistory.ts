import { useEffect } from 'react';
import type { DailyGameState } from '@initial-baseball/shared';
import { rememberCompletedEdition, rememberCompletedOriginalPrimary } from './browserCompletedGameHistory';

export function useCompletedEditionHistory(title: string | undefined, game: DailyGameState | null, originalPrimaryResultId?: string) {
  useEffect(() => {
    if (!game) return;
    try {
      if (originalPrimaryResultId) rememberCompletedOriginalPrimary(globalThis.localStorage,game,originalPrimaryResultId);
      else if (title) rememberCompletedEdition(globalThis.localStorage,title,game);
    } catch { /* Browser history is optional. The signed scorecard remains authoritative. */ }
  }, [title, game, originalPrimaryResultId]);
}
