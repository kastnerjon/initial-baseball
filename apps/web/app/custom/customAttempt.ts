import type { DailyCompletedAtBat } from '@initial-baseball/shared';
import type { CustomLineupV2BrowserState, CustomLineupV2BrowserResolution } from '../customLineupV2BrowserTransport';
import { revealNextHintFromBundle } from '../dailyHintBundle';

export type Active = Extract<CustomLineupV2BrowserState, { attemptMode: 'reserved' }>;
type Terminal = Extract<CustomLineupV2BrowserResolution, { kind: 'terminal' }>;

// Independent depth markers are monotone: neither a stale tab's older
// anchor nor two racing read/modify/write operations can overwrite a higher
// depth. Only server-provided checkpoints can become gameplay tokens.
function key(game: Active, depth: number, saveScope?: string) {
  return 'ib:custom:depth:v2:' + (saveScope === undefined ? '' : saveScope + ':') + game.puzzleId + ':' + game.progressionToken + ':' + depth;
}
export function restoreDepth(game: Active, saveScope?: string): Active {
  try {
    for (let depth = 4; depth > game.hintBundle.revealedCount; depth--) {
      if (localStorage.getItem(key(game, depth, saveScope)) === '1') return applyDepth(game, depth);
    }
  } catch { /* Storage unavailable; only committed server depth is durable. */ }
  return game;
}

function applyDepth(game: Active, depth: number): Active {
  const checkpoint = game.hintBundle.checkpoints.find(c => c.revealedCount === depth);
  return !checkpoint || depth <= game.hintBundle.revealedCount ? game : {
    ...game, progressionToken: checkpoint.progressionToken,
    hintBundle: { ...game.hintBundle, revealedCount: checkpoint.revealedCount },
  };
}

export function revealLocal(anchor: Active, game: Active, saveScope?: string): Active {
  const next = revealNextHintFromBundle(game.hintBundle, game.hintBundle.revealedCount);
  const depth = Math.max(next.revealedCount, restoreDepth(anchor, saveScope).hintBundle.revealedCount);
  try { localStorage.setItem(key(anchor, depth, saveScope), '1'); }
  catch { /* Storage unavailable. Server progress resumes at the last accepted action. */ }
  return applyDepth(anchor, depth);
}

/** Display projection of a successful CAS. Admission always reads the ledger. */
export function terminalFact(game: Active, terminal: Terminal, gaveUp: boolean): DailyCompletedAtBat {
  const pitch = game.atBats[game.hintBundle.pitchNumber - 1]!;
  const struckOut = terminal.result.kind === 'strikeout' && !gaveUp;
  return { ...pitch, outcome: terminal.result.outcome, hintsRevealed: terminal.result.revealedCount,
    wrongGuesses: struckOut ? game.strikeLimit : game.attemptProgress.strikeCount,
    resolution: gaveUp ? 'give_up' : struckOut ? 'strikeout' : 'correct' };
}
