import { applyDailyOutcomeForRuleset } from '@initial-baseball/engine';
import { POINTS_V4_DAILY_RULESET_VERSION, type DailyCompletedAtBat, type DailyGameState, type DailyPublicPuzzle } from '@initial-baseball/shared';
import { createInitialAtBatUiState, createInitialDailyGameState } from './dailyClientState';
import type { LoadedSavedDailyGame, SavedDailyGame } from './dailyLocalStorage';
import { DAILY_STORAGE_SCHEMA_VERSION } from './dailySavedGameCodec';
import { assertPrimaryResumePuzzle, fetchPrimaryAccountResume, type PrimaryAccountResume } from './primaryAccountResume';
import type { AccountLineupContext } from './accountGameResultsContract';
import type { PendingAtBatAdvance } from './dailyAtBatResolution';

function replay(puzzle:DailyPublicPuzzle,facts:DailyCompletedAtBat[]):DailyGameState {
  let game=createInitialDailyGameState(puzzle,POINTS_V4_DAILY_RULESET_VERSION);
  for (const fact of facts) {
    const next=applyDailyOutcomeForRuleset({...game,...fact,totalAtBats:9,rulesetVersion:POINTS_V4_DAILY_RULESET_VERSION});
    game={...game,...next,completedAtBats:[...game.completedAtBats,fact],
      completedPitchLines:[...game.completedPitchLines,{initials:fact.initials,outcome:fact.outcome}]};
  }
  return game;
}
function sameFacts(a:DailyCompletedAtBat[],b:DailyCompletedAtBat[]) {
  return a.length===b.length && a.every((x,i)=>{
    const y=b[i];
    return y && x.pitchNumber===y.pitchNumber && x.initials===y.initials && x.outcome===y.outcome
      && x.hintsRevealed===y.hintsRevealed && x.wrongGuesses===y.wrongGuesses && x.resolution===y.resolution;
  });
}

/** Server facts reconstruct the score. Device-local data can retain only
 * a currently reissued hint checkpoint, or the presentation of the last
 * already-resolved batter for the exact canonical token. No local score merge. */
export function restorePrimaryAccountGame(puzzle:DailyPublicPuzzle,resume:PrimaryAccountResume,loaded:LoadedSavedDailyGame|null):SavedDailyGame {
  assertPrimaryResumePuzzle(resume,puzzle);
  const local=loaded?.savedGame;
  const facts=resume.completedAtBats;
  const gameState=replay(puzzle,facts);
  const names=Object.fromEntries(resume.resolvedNames.map((name,i)=>[i+1,name]));
  const base:SavedDailyGame={schemaVersion:DAILY_STORAGE_SCHEMA_VERSION,puzzleId:puzzle.id,puzzleDate:puzzle.puzzleDate,
    puzzleNumber:puzzle.puzzleNumber,currentPitchIndex:facts.length,gameState,scorecardAnswers:names,pendingAdvance:null,
    progressionToken:resume.progressionToken,atBatState:{...createInitialAtBatUiState(),strikeCount:resume.strikeCount,
      revealCount:resume.hintBundle.revealedCount,revealedHints:resume.hintBundle.hints.slice(0,resume.hintBundle.revealedCount)}};
  if (!local || !loaded?.completedAtBatFactsAreNative) return base;
  const checkpoint=resume.hintBundle.checkpoints.find(x=>x.progressionToken===local.progressionToken);
  if (local.pendingAdvance===null && local.currentPitchIndex===facts.length
    && sameFacts(local.gameState.completedAtBats,facts)
    && (local.progressionToken===resume.progressionToken || checkpoint)) {
    const depth=checkpoint?.revealedCount ?? resume.hintBundle.revealedCount;
    return {...base,progressionToken:checkpoint?.progressionToken??base.progressionToken,
      atBatState:{...base.atBatState,revealCount:depth,revealedHints:resume.hintBundle.hints.slice(0,depth),
        ...(local.atBatState.strikeCount===resume.strikeCount && local.atBatState.wrongGuesses?.length===resume.strikeCount
          ? {wrongGuesses:local.atBatState.wrongGuesses}: {})}};
  }
  const last=facts.at(-1), prior=facts.slice(0,-1);
  const shown=local.atBatState.submittedResult, reveal=local.atBatState.reveal;
  if (last && local.progressionToken===resume.progressionToken && local.pendingAdvance
    && local.currentPitchIndex===facts.length-1 && local.pendingAdvance.nextPitchIndex===facts.length
    && sameFacts(local.gameState.completedAtBats,prior) && sameFacts(local.pendingAdvance.completedAtBats,facts)
    && shown && shown.kind!=='incorrect' && shown.outcome===last.outcome && shown.revealedCount===last.hintsRevealed
    && reveal?.displayName===resume.resolvedNames.at(-1)) {
    const pendingAdvance:PendingAtBatAdvance={inning:gameState.inning,score:gameState.score,points:gameState.points,
      completedAtBats:facts,pitchLines:gameState.completedPitchLines,nextPitchIndex:facts.length};
    return {...base,currentPitchIndex:facts.length-1,gameState:replay(puzzle,prior),pendingAdvance,
      atBatState:{...createInitialAtBatUiState(),submittedResult:shown,reveal,revealCount:last.hintsRevealed,
        strikeCount:last.wrongGuesses}};
  }
  return base;
}

/** Called only while holding the gameplay ownership lock. The preceding
 * account gate supplies metadata, never an active progression snapshot. */
export async function restorePrimaryAccountGameOnOwnership(context:AccountLineupContext,puzzle:DailyPublicPuzzle,
  loaded:LoadedSavedDailyGame|null,signal:AbortSignal|undefined,onLifecycleChanged:()=>void) {
  if (!signal || signal.aborted) throw new Error('Game ownership unavailable');
  const resumed=await fetchPrimaryAccountResume(context,puzzle.id,signal);
  if (signal.aborted) throw new Error('Game ownership cancelled');
  if (resumed.kind==='completed' || resumed.kind==='expired') {
    onLifecycleChanged();
    throw new Error('Game lifecycle changed');
  }
  return resumed.kind==='active' ? {savedGame:restorePrimaryAccountGame(puzzle,resumed,loaded),hintBundle:resumed.hintBundle} : null;
}
