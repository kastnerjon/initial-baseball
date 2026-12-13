'use client';

import { useEffect } from 'react';
import { rememberOriginalPrimaryReplay } from '../browserCompletedGameHistory';

/** Mounted only after server-verified exact original-primary admission. Local navigation hint only. */
export function OriginalPrimaryReplayHistoryMarker({ puzzleDate, puzzleId }: { puzzleDate: string; puzzleId: string }) {
  useEffect(() => {
    try { rememberOriginalPrimaryReplay(globalThis.localStorage, puzzleDate, puzzleId); }
    catch { /* Optional navigation metadata must not interrupt gameplay. */ }
  }, [puzzleDate, puzzleId]);
  return null;
}
