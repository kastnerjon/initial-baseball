'use client';
import {ScoreBreakdownRow} from './ScoreBreakdownRow';
import React, {useEffect,useRef,useState} from 'react';
import {parseCustomLineupTitle} from '@initial-baseball/shared';
import type {projectCreatorReport} from '../serverCreatorReport';
import {CreatorAttributionEditor} from '../account/creations/CreatorAttributionEditor';
import {creationShareUrl} from '../customLineupShareUrl';
import {DeleteCreatorLineup} from './DeleteCreatorLineup';
import {CommunityVisibility} from './CommunityVisibility';

type Report=ReturnType<typeof projectCreatorReport>;
export function CreatorReportBody({report,privatePage=false}:{report:Report;privatePage?:boolean}){
  const {players,total,leaders,average}=report;
  const [expanded,setExpanded]=useState(false);
  const [active,select]=useState<number|null>(null);
  const max=players.length*4;
  const denominator=privatePage?<span className="creator-account-sr-only">/{max}</span>:'/'+max;
  const lineup=<table className="ib-table" aria-label="Lineup">
      <thead><tr><th>AB</th><th>Player</th><th>Avg score</th></tr></thead>
      <tbody>{players.map((p,i)=><ScoreBreakdownRow key={i} number={i+1} columns={3}
        label={'At-bat '+(i+1)+': '+p.name} before={<td>{i+1}</td>} name={p.name}
        data={p.chart??null} active={active} select={select}>
        <td>{p.average==null?'—':p.average.toFixed(1)+'/4'}</td>
      </ScoreBreakdownRow>)}</tbody>
    </table>;
  return <>
    <div className="ib-stats">
      <div>Plays<strong>{total}</strong></div>
      <div>{privatePage?'Average':'Avg score'}<strong>{average==null?'—':<>{average.toFixed(1)}{denominator}</>}</strong></div>
      <div>{privatePage?'Top score':'High score'}<strong>{leaders[0]?<>{leaders[0].points}{denominator}</>:'—'}</strong></div>
    </div>
    {!privatePage&&<><h2>Lineup</h2>{lineup}</>}
    <div className={privatePage?'ib-between ib-report-scores':'ib-between'}><h2>{privatePage?'Top scores':'Leaderboard'}</h2>
      {leaders.length>3&&<button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        {expanded?'Show less':total>10?'Top 10':'View all'}</button>}</div>
    {!total?<p>No eligible finishes yet.</p>:<table className="ib-table" aria-label="Leaderboard">
      <thead className={privatePage?'creator-account-sr-only':undefined}><tr><th>Rank</th><th>Player</th><th>Points</th></tr></thead>
      <tbody>{leaders.slice(0,expanded?10:3).map((p,i)=><tr key={i}>
        <td>{p.rank}</td><th scope="row">{p.name??'Anonymous'}</th><td>{p.points}{privatePage?' pts':''}</td>
      </tr>)}</tbody>
    </table>}
    <small className={privatePage?'ib-report-eligibility':undefined}>Plays count eligible finishes. Creator plays are excluded.</small>
    {privatePage&&<details><summary><h2>Lineup</h2></summary>{lineup}</details>}
  </>;
}

type Props={puzzleId:string;attributionEnabled?:boolean;communityEnabled?:boolean};
type PageReport=({kind:'summary';title:string;issuedAt:string}|(Report & {management:string|undefined})) & {listed?:boolean|undefined};

function readReport(value:unknown,context:string|null):PageReport{
  const r=value as Report & {kind?:unknown;listed?:boolean};
  if(!r||!parseCustomLineupTitle(r.title).ok||typeof r.issuedAt!=='string'||!Number.isFinite(Date.parse(r.issuedAt))||
    (r.listed!==undefined&&typeof r.listed!=='boolean'))throw new Error();
  if(r.kind==='summary'&&Object.keys(r).every(k=>['kind','title','issuedAt','listed'].includes(k))){
    return {kind:'summary',title:r.title,issuedAt:r.issuedAt,listed:r.listed};
  }
  const {total,players,leaders,average}=r;
  if(r.kind!==undefined||'error' in r||(r.username!==null&&typeof r.username!=='string')||
    !Number.isSafeInteger(total)||total<0||!Array.isArray(players)||!players.length||players.length>10||
    (total===0?average!==null:average===null||!Number.isFinite(average)||average<0||average>players.length*4)||
    !players.every(p=>typeof p?.name==='string'&&(p.average===null||Number.isFinite(p.average)&&p.average>=0&&p.average<=4)&&
      (p.chart===undefined||(p.chart?.total===total&&total>0&&Array.isArray(p.chart.bars)&&p.chart.bars.every(b=>
        Number.isFinite(b?.points)&&Number.isSafeInteger(b.count)&&b.count>=0&&typeof b.selected==='boolean'))))||
    !Array.isArray(leaders)||leaders.length!==Math.min(10,total)||!leaders.every(p=>
      Number.isSafeInteger(p?.rank)&&p.rank>0&&p.rank<=total&&Number.isFinite(p.points)&&
      p.points>=0&&p.points<=players.length*4&&(p.name===null||typeof p.name==='string')))throw new Error();
  return {...r,management:context&&/^[0-9a-f]{64}$/.test(context)?context:undefined};
}

function FriendLink({puzzleId,attributionEnabled,report,onOwnerLost}:Props & {report:PageReport;onOwnerLost:()=>void}){
  const [copied,setCopied]=useState('');
  async function copy(){
    try{
      const url=creationShareUrl(puzzleId,location.origin);
      if(!url)throw new Error();
      await navigator.clipboard.writeText(url);setCopied('Link copied.');
    }catch{setCopied('Open the friend link and copy its address.');}
  }
  return <div className="ib-report-share">
    {'username' in report&&<small>Created by {report.username??'you'}</small>}
    <div className="ib-between">
      <a href={'/custom/'+puzzleId}>Open friend link</a>
      <button type="button" onClick={()=>void copy()}>Copy friend link</button>
    </div><span role="status">{copied}</span>
    {attributionEnabled&&<CreatorAttributionEditor puzzleId={puzzleId} onOwnerLost={onOwnerLost}/>}
  </div>;
}

export function CreatorReport(props:Props){
  return <PrivateReport key={props.puzzleId} {...props}/>;
}
function PrivateReport({puzzleId,attributionEnabled=false,communityEnabled=false}:Props){
  const [report,setReport]=useState<PageReport|null>(null);
  const [retryable,setRetryable]=useState(false);
  const [reload,setReload]=useState(0);
  const retired=useRef(false);
  const back=useRef<HTMLAnchorElement>(null);
  function finishDeletion(deleted:boolean) {
    retired.current=deleted;
    setRetryable(false);
    setReport(null);
    setSharing(false);
    setStatus(deleted?'Lineup deleted. Existing games and results are preserved.':
      'Lineup unavailable. Check My Creations or sign in as the creator.');
    back.current?.focus();
  }
  const [status,setStatus]=useState('Loading lineup…');
  const [sharing,setSharing]=useState(false);
  useEffect(()=>{
    let controller:AbortController|undefined;
    let timer:number|undefined;
    let suspended=false;
    function hide(){
      if(retired.current)return;
      suspended=true;
      controller?.abort();window.clearTimeout(timer);
      setReport(null);setRetryable(false);setSharing(false);setStatus('Loading lineup…');
    }
    async function refresh(){
      if(retired.current)return;
      hide();
      if(document.hidden)return;
      suspended=false;
      controller=new AbortController();
      const request=controller;
      timer=window.setTimeout(()=>{request.abort();setRetryable(true);setStatus('Request timed out.');},12000);
      try{
        const response=await fetch('/api/account/creator-report',{credentials:'same-origin',cache:'no-store',
          redirect:'error',signal:request.signal,headers:{'x-creator-context':'page','x-creator-lineup':puzzleId}});
        if([401,403,404,409].includes(response.status)){
          if(!request.signal.aborted)setStatus('Lineup unavailable. Check My Creations or sign in as the creator.');
          return;
        }
        if(response.status!==200)throw new Error();
        const data=readReport(await response.json(),response.headers.get('x-creator-management'));
        if(!request.signal.aborted){
          setReport(data);
          if('kind' in data){setRetryable(true);setStatus('Statistics are temporarily unavailable.');}
        }
      }catch{
        if(!request.signal.aborted){setRetryable(true);setStatus('Lineup unavailable.');}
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
  const reloadReport=()=>setReload(value=>value+1);
  return <main className="creator-account-page creator-account-creations-page">
    <div className="creator-account-content ib-book ib-report">
      <div className="ib-between ib-report-title"><h1>{report?.title??'Custom lineup'}</h1>
        {report&&<button type="button" className="ib-action" aria-expanded={sharing} onClick={()=>setSharing(!sharing)}>
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M10 13V2m-4 4 4-4 4 4M6 9H3v9h14V9h-3"/></svg>Share</button>}</div>
      {report&&<small className="ib-report-meta">
        {report.listed!==undefined&&(report.listed?'Public · ':'Link only · ')}
        <time dateTime={report.issuedAt}>{new Date(report.issuedAt).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}</time>
      </small>}
      {report&&sharing&&<FriendLink puzzleId={puzzleId} attributionEnabled={attributionEnabled} report={report}
        onOwnerLost={()=>finishDeletion(false)}/>}
      {!report||'kind' in report?<><p role="status">{status}</p>
        {retryable&&<button type="button" className="creator-account-secondary" onClick={reloadReport}>Try again</button>}
      </>:<>
        <CreatorReportBody report={report} privatePage/>
        {(communityEnabled||report.management)&&<CommunityVisibility puzzleId={puzzleId}
          onListed={listed=>setReport(current=>current===report?{...report,listed}:current)}
          onOwnerLost={()=>finishDeletion(false)}
          listingEnabled={communityEnabled} management={report.management?
            <DeleteCreatorLineup puzzleId={puzzleId} title={report.title} context={report.management}
              onRecheck={reloadReport} onFinish={finishDeletion}/>:undefined}/>}
      </>}
      <a className="ib-report-back" ref={back} href="/account/creations">‹ Back to My Creations</a>
    </div>
  </main>;
}
