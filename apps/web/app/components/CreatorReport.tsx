'use client';
import {ScoreBreakdownRow} from './ScoreBreakdownRow';
import React, {useEffect,useRef,useState} from 'react';
import type {projectCreatorReport} from '../serverCreatorReport';
import {CreatorAttributionEditor} from '../account/creations/CreatorAttributionEditor';
import {creationShareUrl} from '../customLineupShareUrl';
import {DeleteCreatorLineup} from './DeleteCreatorLineup';
import {CommunityVisibility} from './CommunityVisibility';

type Report=ReturnType<typeof projectCreatorReport>;
export function CreatorReportBody({report}:{report:Report}){
  const {players,total,leaders,average}=report;
  const [expanded,setExpanded]=useState(false);
  const [active,select]=useState<number|null>(null);
  const max=players.length*4;
  return <>
    <div className="ib-stats">
      <div>Plays<strong>{total}</strong></div>
      <div>Avg score<strong>{average==null?'—':average.toFixed(1)+'/'+max}</strong></div>
      <div>High score<strong>{leaders[0]?leaders[0].points+'/'+max:'—'}</strong></div>
    </div>
    <h2>Lineup</h2>
    <table className="ib-table" aria-label="Lineup">
      <thead><tr><th>AB</th><th>Player</th><th>Avg score</th></tr></thead>
      <tbody>{players.map((p,i)=><ScoreBreakdownRow key={i} number={i+1} columns={3}
        label={'At-bat '+(i+1)+': '+p.name} before={<td>{i+1}</td>} name={p.name}
        data={p.chart??null} active={active} select={select}>
        <td>{p.average==null?'—':p.average.toFixed(1)+'/4'}</td>
      </ScoreBreakdownRow>)}</tbody>
    </table>
    <div className="ib-between"><h2>Leaderboard</h2>
      {leaders.length>3&&<button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        {expanded?'Show less':total>10?'Top 10':'View all'}</button>}</div>
    {!total?<p>No eligible finishes yet.</p>:<table className="ib-table" aria-label="Leaderboard">
      <thead><tr><th>Rank</th><th>Player</th><th>Points</th></tr></thead>
      <tbody>{leaders.slice(0,expanded?10:3).map((p,i)=><tr key={i}>
        <td>{p.rank}</td><th scope="row">{p.name??'Anonymous'}</th><td>{p.points}</td>
      </tr>)}</tbody>
    </table>}
    <small>Plays count eligible finishes. Creator plays are excluded.</small>
  </>;
}

export function CreatorReport({puzzleId,attributionEnabled=false,communityEnabled=false}:{
  puzzleId:string;attributionEnabled?:boolean;communityEnabled?:boolean;
}){
  const [report,setReport]=useState<(Report & {management:string|undefined})|null>(null);
  const [shareable,setShareable]=useState(false);
  const [reload,setReload]=useState(0);
  const retired=useRef(false);
  const back=useRef<HTMLAnchorElement>(null);
  function finishDeletion(deleted:boolean) {
    retired.current=deleted;
    setShareable(false);
    setReport(null);
    setSharing(false);
    setCopied('');
    setStatus(deleted?'Lineup deleted. Existing games and results are preserved.':
      'Lineup unavailable. Check My Creations or sign in as the creator.');
    back.current?.focus();
  }
  const [status,setStatus]=useState('Loading lineup…');
  const [sharing,setSharing]=useState(false);
  const [copied,setCopied]=useState('');
  useEffect(()=>{
    let controller:AbortController|undefined;
    let timer:number|undefined;
    let suspended=false;
    function hide(){
      if(retired.current)return;
      suspended=true;
      controller?.abort();window.clearTimeout(timer);
      setReport(null);setShareable(false);setSharing(false);setCopied('');setStatus('Loading lineup…');
    }
    async function refresh(){
      if(retired.current)return;
      hide();
      if(document.hidden)return;
      suspended=false;
      controller=new AbortController();
      const request=controller;
      timer=window.setTimeout(()=>{request.abort();setShareable(true);setStatus('Request timed out. Reload to retry.');},12000);
      try{
        const response=await fetch('/api/account/creator-report',{credentials:'same-origin',cache:'no-store',
          signal:request.signal,headers:{'x-creator-context':'page','x-creator-lineup':puzzleId}});
        if([401,403,404,409].includes(response.status)){
          if(!request.signal.aborted)setStatus('Lineup unavailable. Check My Creations or sign in as the creator.');
          return;
        }
        if(!response.ok)throw new Error();
        const data:Report=await response.json();
        if(!request.signal.aborted){
          const context=response.headers.get('x-creator-management');
          const management=context && /^[0-9a-f]{64}$/.test(context)?context:undefined;
          setShareable(true);
          setReport({...data,management});
        }
      }catch{
        // The public link still works during a temporary statistics outage.
        if(!request.signal.aborted){setShareable(true);setStatus('Lineup unavailable. Reload to retry.');}
      }finally{if(controller===request)window.clearTimeout(timer);}
    }
    function resume(){if(suspended&&!document.hidden)void refresh();}
    function visibility(){if(document.hidden)hide();else resume();}
    function restore(event:PageTransitionEvent){if(event.persisted)resume();}
    window.addEventListener('blur',hide);
    window.addEventListener('focus',resume);
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',hide);
    window.addEventListener('pageshow',restore);
    void refresh();
    return ()=>{controller?.abort();window.clearTimeout(timer);
      window.removeEventListener('blur',hide);
      window.removeEventListener('focus',resume);
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',hide);
      window.removeEventListener('pageshow',restore);};
  },[puzzleId,reload]);
  async function copy(){
    try{
      const url=creationShareUrl(puzzleId,location.origin);
      if(!url)throw new Error();
      await navigator.clipboard.writeText(url);setCopied('Link copied.');
    }catch{setCopied('Open the friend link and copy its address.');}
  }
  return <main className="creator-account-page creator-account-creations-page">
    <div className="creator-account-content ib-book">
      <a ref={back} href="/account/creations">‹ My Creations</a>
      <div className="ib-between"><h1>{report?.title??'Custom lineup'}</h1>
          {shareable&&<button type="button" className="ib-action" aria-expanded={sharing} onClick={()=>setSharing(!sharing)}>Share</button>}</div>
        {report&&<small>{new Date(report.issuedAt).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})} · Created by {report.username??'you'}</small>}
        {shareable&&sharing&&<div><div className="ib-between">
          <a href={'/custom/'+puzzleId}>Open friend link</a>
          <button type="button" onClick={()=>void copy()}>Copy friend link</button>
        </div><span role="status">{copied}</span>
          {attributionEnabled&&<CreatorAttributionEditor puzzleId={puzzleId}/>}</div>}
        {!report?<p role="status">{status}</p>:<>
        {(communityEnabled||report.management)&&<CommunityVisibility key={puzzleId} puzzleId={puzzleId}
          listingEnabled={communityEnabled} management={report.management?
            <DeleteCreatorLineup puzzleId={puzzleId} title={report.title} context={report.management}
              onRecheck={()=>setReload(value=>value+1)} onFinish={finishDeletion}/>:undefined}/>}
        <CreatorReportBody report={report}/>
      </>}
    </div>
  </main>;
}
