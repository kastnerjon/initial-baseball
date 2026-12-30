import 'server-only';
import { getDailyPuzzleNumber } from '@initial-baseball/daily';
import { getCanonicalDailyPlayer } from './canonicalDailyPlayerLookup';
import type { DailyAdminHistoricalLineup, DailyAdminWorkflow } from './dailyAdminWorkflow';
import { requiredPreparedPrimaryStart } from './forwardPrimaryPolicy';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { MissingPreparedDaily } from './missingPreparedDaily';
import { createAuthoritativeOriginalPrimarySource } from './serverAuthoritativeOriginalPrimary';
import { createServerSupabaseClient } from './serverSupabaseClient';

/** Called only after admin authentication. Prepared mode cannot issue or generate. */
export async function readAdminToday(date: string, workflow: Pick<DailyAdminWorkflow, 'getHistory'>)
  : Promise<DailyAdminHistoricalLineup> {
  const cutoff = requiredPreparedPrimaryStart();
  if (!cutoff || date < cutoff) return (await workflow.getHistory(date, 1))[0]!;
  const empty = { puzzleDate: date, puzzleNumber: getDailyPuzzleNumber(date), players: [] };
  try {
    const read = createAuthoritativeOriginalPrimarySource(createServerSupabaseClient(),
      () => { throw new Error('Expected prepared Daily'); }, getPacificDailyDateString, cutoff, cutoff);
    const puzzle = await read(date);
    if (date !== getPacificDailyDateString() || !puzzle.originalPrimarySealed || puzzle.puzzleDate !== date)
      return { ...empty, status: 'unverified' };
    return {
      puzzleDate: date, puzzleNumber: puzzle.puzzleNumber, status: puzzle.status,
      players: puzzle.pitches.map(({ pitchNumber, player }) => ({
        slot: pitchNumber, displayName: player.displayName,
        yearsPlayedDisplay: getCanonicalDailyPlayer(player.playerId)?.yearsPlayedDisplay ?? '—',
      })),
    };
  } catch (error) {
    return { ...empty, status: error instanceof MissingPreparedDaily && error.day === date ? 'missing' : 'unverified' };
  }
}
