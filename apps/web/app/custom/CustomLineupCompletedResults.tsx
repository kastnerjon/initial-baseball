'use client';

import { rememberRank } from '../gameLibrary';
import React, { useCallback,useEffect,useState,type JSX } from 'react';
import { useAccountLineupContext } from '../components/AccountLineupGate';
import type { DailyCompletedAtBat } from '@initial-baseball/shared';
import type { CustomLineupV2PublicAtBat } from '../customLineupV2BrowserTransport';
import type { DailyScorecardAnswers } from '../dailyScorecard';
import { createDailyScorecardPoints } from '../dailyScorecard';
import type { DailyNineCompletedComparisonState } from '../useDailyNineCompletedComparison';
import type { CustomCompetitiveSnapshot } from '../customCompetitiveSnapshot';
import { createCustomCompetitivePresentation } from '../customCompetitivePresentation';
import { readCustomCompetitiveSnapshot } from '../customCompetitiveBrowserTransport';
import { CustomLineupScorecard } from './CustomLineupScorecard';
import { CustomLineupCompletionDisplay } from './CustomLineupCompletionDisplay';
import { DailyShareCard } from '../components/DailyShareCard';
import { CustomLineupLeaderboard } from './CustomLineupLeaderboard';
import { ResultsDisclosure } from '../components/ResultsDisclosure';
import { createCustomLineupResultShareText } from './customLineupResultShare';

type Props={
  puzzleId:string; displayTitle?:string|null; atBats:readonly CustomLineupV2PublicAtBat[];
  completedAtBats:readonly DailyCompletedAtBat[]; answers:DailyScorecardAnswers;
  strikeLimit:number; admission:'idle'|'saving'|'saved'|'private'|'error';
  retryAdmission:()=>void; comparisonEnabled:boolean; completionDisplayEnabled:boolean;
  /** Defined only on verified account readback. No browser credential read or naming write. */
  verifiedSnapshot?:CustomCompetitiveSnapshot|null;
};
type ReadState={kind:'loading'|'unavailable'}|{kind:'ready';snapshot:CustomCompetitiveSnapshot;
  presentation:ReturnType<typeof createCustomCompetitivePresentation>};
export function CustomLineupCompletedResults(props:Props): JSX.Element {
  const {puzzleId,displayTitle,atBats,completedAtBats,answers,strikeLimit,admission,retryAdmission,
    comparisonEnabled,completionDisplayEnabled,verifiedSnapshot}=props;
  const expectedAccount=useAccountLineupContext()?.accountId;
  const score=Object.values(createDailyScorecardPoints([...completedAtBats],'points-v4')).reduce((a,b)=>a+b,0);
  const canRead=comparisonEnabled && admission==='saved';
  const [revision,setRevision]=useState(0);
  const refresh=useCallback(()=>setRevision(value=>value+1),[]);
  const [origin,setOrigin]=useState('');
  useEffect(()=>{ setOrigin((globalThis as { location?:{origin:string} }).location?.origin ?? ''); },[]);
  const shareText=admission==='saved'?createCustomLineupResultShareText(puzzleId,origin,atBats.length,completedAtBats,displayTitle):null;
  const identity=puzzleId+':'+atBats.length+':'+score;
  const [read,setRead]=useState<{identity:string;revision:number; state:ReadState}|null>(null);
  useEffect(()=>{
    if(!canRead || verifiedSnapshot !== undefined) { setRead(null); return; }
    const controller=new AbortController();
    setRead({identity,revision,state:{kind:'loading'}});
    void readCustomCompetitiveSnapshot(puzzleId,controller.signal,undefined,expectedAccount).then(snapshot=>{
      // Verify immutable N and own score and all histogram totals before display.
      const presentation=createCustomCompetitivePresentation(snapshot,atBats.length,score);
      if(!controller.signal.aborted) setRead({identity,revision,state:{kind:'ready',snapshot,presentation}});
    }).catch(()=>{
      if(!controller.signal.aborted) setRead({identity,revision,state:{kind:'unavailable'}});
    });
    return ()=>controller.abort();
  },[canRead,puzzleId,atBats.length,score,revision,identity,expectedAccount,verifiedSnapshot]);
  const state: ReadState|null = !canRead ? null : verifiedSnapshot !== undefined
    ? verifiedSnapshot === null ? {kind:'unavailable'} : {kind:'ready',snapshot:verifiedSnapshot,
        presentation:createCustomCompetitivePresentation(verifiedSnapshot,atBats.length,score)}
    : read?.identity===identity && read.revision===revision ? read.state : null;
  const snapshot=state?.kind==='ready'?state.snapshot:null;
  useEffect(()=>{
    if(snapshot) rememberRank(expectedAccount ?? null,puzzleId,snapshot.ownRank,snapshot.eligibleCount);
  },[snapshot,expectedAccount,puzzleId]);
  const presentation=state?.kind==='ready'?state.presentation:null;
  const comparison:DailyNineCompletedComparisonState|undefined=!comparisonEnabled||admission==='private'?undefined:
    presentation?.completed ?? {status:admission==='error'||state?.kind==='unavailable'?'unavailable':'loading',ownPoints:score};
  return <>
    <CustomLineupScorecard atBats={atBats} completedAtBats={completedAtBats} currentPitch={null}
      strikeLimit={strikeLimit} answers={answers}
      {...(comparison===undefined?{}:{completedComparison:comparison})}
      {...(presentation===null?{}:{comparisons:presentation.comparisons})}/>
    <section className="custom-lineup-finished">
      <p aria-live="polite">{admission==='saved'?'Result saved.':admission==='private'?'Result saved to your account. Your first eligible score remains on the leaderboard.':admission==='saving'?'Saving your result…':
        admission==='error'?'Could not save the result yet.':'Result complete.'}</p>
      {admission==='error' && <button type="button" className="custom-lineup-secondary" onClick={retryAdmission}>Retry saving result</button>}
    </section>
    {canRead && <ResultsDisclosure title="Leaderboard" defaultOpen={false}>
      <CustomLineupLeaderboard
        snapshot={state?.kind === 'ready' ? state.snapshot : undefined}
        status={state?.kind === 'unavailable' ? 'unavailable' : 'loading'}
        {...(verifiedSnapshot === undefined ? {refresh} : {})} />
    </ResultsDisclosure>}
    {completionDisplayEnabled && admission==='saved' &&
      <CustomLineupCompletionDisplay key={puzzleId} puzzleId={puzzleId} onSaved={refresh}/>}
    {shareText!==null && <ResultsDisclosure title="Share Result" defaultOpen={false}>
      <div><p>Includes the private friend link. Anyone with that link can play.</p>
        <DailyShareCard shareText={shareText} showHeading={false} compact/>
      </div>
    </ResultsDisclosure>}
  </>;
}
