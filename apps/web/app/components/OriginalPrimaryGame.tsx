'use client';

import { useEffect, useState, type JSX } from 'react';
import { formatDailyShareText } from '@initial-baseball/engine';
import type { DailyBootstrap } from '../dailyRuntimeContracts';
import { createOriginalPrimaryAttemptHttpTransport } from '../originalPrimaryAttemptHttpTransport';
import { originalPrimaryLegacyState } from '../originalPrimaryLegacyState';
import { getBrowserDailyAtBatLockPort, getDailyAtBatOwnershipLockName } from '../dailyAtBatOwnershipCoordinator';
import { restoreCompetitiveHintSafely } from '../competitiveDailyLocalHint';
import { createCompletedDailyShareResult } from '../dailyCompletedShareResult';
import { createDailyScorecardPoints } from '../dailyScorecard';
import { useCompletedEditionHistory } from '../useCompletedEditionHistory';
import { createDailyNineCompletedComparisonInput, useDailyNineCompletedComparison } from '../useDailyNineCompletedComparison';
import { useDailyNineScorecardComparisons } from '../useDailyNineScorecardComparisons';
import type { restoreCompetitiveScorecard } from '../restoreCompetitiveScorecard';
import { DailyGameplayHeader, type DailyGameplayHeaderContent } from './DailyGameplayHeader';
import { DailyBannerHelp } from './DailyBannerHelp';
import { DailyInningGame } from './DailyInningGame';
import { GameCompleteView } from './GameCompleteView';

type Card = ReturnType<typeof restoreCompetitiveScorecard>;
type State = { status:'loading'|'error'|'legacy' } | { status:'ready'; card:Card; bootstrap:DailyBootstrap|null };
type Props = { legacy:DailyBootstrap; header:DailyGameplayHeaderContent; archivePath?:string; newStarts:boolean };

function storage(): Storage|null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}
function markerKey(id:string) { return 'initial-baseball:original-primary-authority:v1:'+id; }

/** Reuse the Daily gameplay surface, but never the consistency-only uploader
 * for a server-owned game. New starts are deliberately gated separately from
 * restores, and legacy state is never converted or deleted. */
export function OriginalPrimaryGame({legacy,header,archivePath,newStarts}:Props): JSX.Element {
  const {puzzle}=legacy;
  const [state,setState]=useState<State>({status:'loading'});
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let closed=false;
    const controller=new AbortController();
    let release=()=>{};
    const held=new Promise<void>(resolve=>{release=resolve;});
    const client=createOriginalPrimaryAttemptHttpTransport(puzzle.id);
    const cache=storage();
    const key=markerKey(puzzle.id);
    const remember=(value:string)=>{try {cache?.setItem(key,value);} catch {/* optional browser cache */}};
    const ready=(card:Card)=>{
      if (closed) return;
      remember('confirmed');
      setState({status:'ready',card,bootstrap:card.status==='active'?restoreCompetitiveHintSafely(card.bootstrap):null});
    };
    async function inspect(allowNew:boolean) {
      if (closed) return;
      // Network/Auth failures are not "no result". Never fall back after a
      // potentially committed start, or after a rejected bound-account read.
      const existing=await client.scorecard();
      if (closed) return;
      if (existing) {ready(existing); await held; return;}
      let marker:string|null=null;
      try {marker=cache?.getItem(key)??null;} catch {/* unknown storage falls back to legacy only before a new start */}
      if (marker==='confirmed' || (marker!==null && marker!=='pending')) throw Error('Saved game unavailable.');
      if (marker==='pending' && (!allowNew || !newStarts)) throw Error('Saved start unavailable.');
      const legacyState=originalPrimaryLegacyState(puzzle,cache);
      if (marker===null && (!allowNew || !newStarts || legacyState!=='none')) {
        setState({status:'legacy'});
        return;
      }
      // Prevent a response-loss retry from entering the old uploader.
      if (!cache) throw Error('Browser storage unavailable.');
      cache.setItem(key,'pending');
      ready(await client.bootstrap());
      await held;
    }
    async function play() {
      const lock=getBrowserDailyAtBatLockPort();
      // Without a shared lock, allow existing signed attempts to recover, but
      // never allocate a new signed start beside a possible legacy tab.
      if (!lock) {await inspect(false); return;}
      const lockName=getDailyAtBatOwnershipLockName({...puzzle,rulesetVersion:'points-v4'});
      await lock.requestExclusive(lockName,controller.signal,()=>inspect(true));
    }
    void play().catch(()=>{if (!closed) setState({status:'error'});});
    return ()=>{closed=true;controller.abort();release();};
  },[puzzle.id,puzzle.puzzleDate,puzzle.puzzleNumber,newStarts,retry]);
  const refresh=()=>{setState({status:'loading'});setRetry(v=>v+1);};
  if (state.status==='legacy') return <DailyInningGame header={header} puzzle={puzzle} rulesetVersion={legacy.rulesetVersion}
    initialProgressionToken={legacy.progressionToken} initialHintBundle={legacy.hintBundle}
    {...(archivePath===undefined?{}:{archivePath})} />;
  if (state.status==='ready') {
    const {card,bootstrap}=state;
    if (card.status==='completed') return <CompletedOriginalPrimary card={card} header={header}
      {...(archivePath===undefined?{}:{archivePath})}/>;
    if (bootstrap && card.comparisonResultId) return <DailyInningGame header={header} puzzle={bootstrap.puzzle}
      rulesetVersion={bootstrap.rulesetVersion} initialProgressionToken={bootstrap.progressionToken}
      initialHintBundle={bootstrap.hintBundle} competitiveCard={card} originalPrimaryAttempt
      originalPrimaryResultId={card.comparisonResultId} onCompetitiveActionFailure={refresh}
      {...(archivePath===undefined?{}:{archivePath})}/>;
  }
  return <><DailyGameplayHeader {...header} hideHelp/><section className="game-shell" aria-live="polite">
    <p>{state.status==='error'?'Your saved game could not be opened. Sign in to the account used to play, then try again.':'Opening your game…'}</p>
    {state.status==='error'&&<button className="button-primary" onClick={refresh}>Reload game</button>}
    </section><DailyBannerHelp>{header.howTo}</DailyBannerHelp></>;
}
function CompletedOriginalPrimary({card,header,archivePath}:{card:Extract<Card,{status:'completed'}>;header:DailyGameplayHeaderContent;archivePath?:string}) {
  const {gameState,scorecardAnswers,comparisonResultId}=card;
  const {puzzle,rulesetVersion,points}=gameState;
  useCompletedEditionHistory(undefined,gameState,comparisonResultId);
  const comparison=useDailyNineCompletedComparison(createDailyNineCompletedComparisonInput({
    puzzle,rulesetVersion,points,terminalPoints:null,excludedResultId:comparisonResultId??null,
  }));
  const pitchNumbers=puzzle.pitches.map(p=>p.pitchNumber);
  const atBats=useDailyNineScorecardComparisons({enabled:true,puzzle,rulesetVersion,
    requestedPitchNumbers:pitchNumbers,completedPitchNumbers:pitchNumbers,excludedResultId:comparisonResultId??null});
  const share=createCompletedDailyShareResult(gameState,true,archivePath)!;
  return <><DailyGameplayHeader {...header} hideHelp/><GameCompleteView scorecardAnswers={scorecardAnswers}
    shareResult={share} shareText={formatDailyShareText(share)} comparison={comparison.state}
    atBatComparisons={atBats.comparisons} atBatPoints={createDailyScorecardPoints(gameState.completedAtBats,rulesetVersion)}
    leaderboard={{puzzle,originalPrimary:true}}/><DailyBannerHelp>{header.howTo}</DailyBannerHelp></>;
}
