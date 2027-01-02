'use client';

import React, { useEffect, useMemo, useState } from 'react';
import type { RankedLineups as Feed, RankedItem } from '../serverDiscoverHighlights';
import type { DiscoverFilter } from '../officialDiscoverQuery';
import { LineupRow } from '../components/presentation/LineupRow';
import { dailyResultPath } from '../dailyResultNavigation';
import { playCount } from '../lineupIdentity';
import { useDiscoverGames } from './DiscoverResults';
import { ProgressNote, UnplayedList, useDiscoverStatus, useStatusSuffix } from './DiscoverStatus';
import { LineupReport } from './CommunityDiscover';
import { officialDiscoverStatus, useLocalOfficialHistory, type OfficialDiscoverRow } from './OfficialDiscoverRows';

const label = new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
const dayOf=(item:RankedItem)=>'creator' in item ? new Date(item.publishedAt).toISOString().slice(0,10) : item.puzzleDate;
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

// Rank is assigned on the server after public admission. Neither searching,
// changing status nor paging should renumber a surviving game.
function RankedRows({feed,filter}:{feed:Feed;filter:DiscoverFilter}) {
  const status=useDiscoverStatus()?.value??'';
  const fresh=status==='unplayed';
  const suffix=useStatusSuffix();
  const {games,allowLocal,completed,progress,customStatus,unplayed}=useDiscoverGames();
  const official=useMemo(()=>feed.items.flatMap((item):OfficialDiscoverRow[]=>{
    if('creator' in item)return [];
    const {puzzleId,puzzleDate,puzzleNumber,href,title,primary}=item;
    return [{date:puzzleDate,href,title,status:primary?'Play / resume':'Scored play',
      identity:{puzzleId,puzzleDate,puzzleNumber}}];
  }),[feed]);
  const index=useMemo(()=>new Map(official.map(row=>[row.identity!.puzzleId,row])),[official]);
  const local=useLocalOfficialHistory(official,true,progress.guest&&progress.cutoff?progress.cutoff:null,
    fresh?unplayed.scope:undefined,fresh?progress.cutoff:undefined);
  const [limit,setLimit]=useState(30);
  const query=normalize(filter.title??'');
  const pending=progress.pending||!local.history;
  const incompleteHistory=local.history?.status!=='ready'||!!local.history?.unreadableRecords;
  const hints=useMemo(()=>new Map(games.map(game=>[game.id,game])),[games]);
  const rows=feed.items.flatMap<{item:RankedItem;day:string;action:string;href:string}>(item=>{
    const day=dayOf(item);
    if(filter.date&&day!==filter.date)return [];
    if(query&&!normalize(item.title).includes(query)&&!('creator' in item&&normalize(item.creator).includes(query)))return [];
    if(status&&(pending||!progress.known))return [];
    if('creator' in item){
      const state=customStatus(item.puzzleId,local.history);
      if(fresh?!unplayed.custom(item.puzzleId):status&&status!==state)return [];
      return [{item,day,action:state==='complete'?'Results':state==='active'?'Resume':'Play',
        href:'/custom/'+encodeURIComponent(item.puzzleId)}];
    }
    const row=index.get(item.puzzleId)!;
    const id=row.identity!;
    const hint=hints.get(item.puzzleId);
    const personal=completed(id)?'Results':allowLocal(id)?officialDiscoverStatus(row,local.history,local.saved):'Play';
    const action=personal==='Results'||(hint?.date===day&&hint.state==='complete')?'Results':
      personal==='Resume'||(hint?.date===day&&hint.state==='active')?'Resume':'Play';
    if(fresh&&(!item.primary||!local.empty.has(id.puzzleId)||!unplayed.daily(id)))return [];
    if((status==='complete'&&action!=='Results')||(status==='active'&&action!=='Resume'))return [];
    return [{item,day,action,href:personal==='Results'?dailyResultPath(id):item.href}];
  });
  function render({item,action,day,href}:typeof rows[number]){
    const creator='creator' in item;
    const byline=creator?{name:item.creator,href:'/archive?tab=community&creator='+encodeURIComponent(item.creatorKey)+suffix}:undefined;
    const summary=[item.plays!==null?playCount(item.plays):'',creator?'':'Official',label.format(Date.parse(day))].filter(Boolean).join(' · ');
    return <li key={item.puzzleId}>
      {item.rank!==null&&<span className="sr-only">Rank {item.rank}</span>}
      <span className="sr-only">{creator?item.atBats:9} {creator&&item.atBats===1?'at-bat':'at-bats'}</span>
      <LineupRow title={item.title} action={action} href={href} difficulty={null} byline={byline}
        badge={item.rank===null?String(creator?item.atBats:9):'#'+item.rank} summary={summary}/>
      {creator&&<LineupReport item={item}/>}
    </li>;
  }
  const title=feed.kind==='hot'?'Last 24 hours':'Recent lineups';
  return <>
    <div className="discover-list-heading"><h2>{title}</h2>{feed.kind==='hot'&&<small>Updated hourly</small>}</div>
    {!feed.items.length?<p role="status">No public lineups yet.</p>:fresh?
      <UnplayedList label={title} items={rows} id={row=>row.item.puzzleId} render={render} pending={pending}
        guest={progress.guest} community={false} errorShown={unplayed.errorShown}
        unavailable={unplayed.dailyMissing||unplayed.customMissing||local.failed||incompleteHistory}/>:
      <>
        {status?<ProgressNote pending={pending} incomplete={progress.incomplete||incompleteHistory} count={rows.length}/>:!rows.length&&<p role="status">No matching lineups.</p>}
        {!!rows.length&&<ul role="list" className="lineup-list" aria-label={title}>{rows.slice(0,limit).map(render)}</ul>}
        {rows.length>limit&&<button type="button" className="discover-reset" onClick={()=>setLimit(n=>n+30)}>More lineups →</button>}
      </>}
  </>;
}

// A public, no-cookie read shared by all local filters. Discard listings on
// background and page-cache return. Refresh on the hour even in an open tab.
export function RankedLineups({filter}:{filter:DiscoverFilter}){
  const [attempt,retry]=useState(0);
  const [feed,setFeed]=useState<Feed|'error'|null>(null);
  const status=useDiscoverStatus()?.value;
  useEffect(()=>{
    let active:AbortController|undefined;
    let timer:number;
    function clear(){active?.abort();active=undefined;window.clearTimeout(timer);setFeed(null);}
    function read(){
      clear();
      if(document.hidden)return;
      const controller=new AbortController();
      active=controller;
      const started=Date.now();
      timer=window.setTimeout(()=>{controller.abort();setFeed('error');},5500);
      void fetch('/api/community?view=ranked',{cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal})
        .then(async response=>{
          if(!response.ok)throw new Error();
          const value:Feed=await response.json();
          if(controller.signal.aborted)return;
          const received=Date.now();
          const elapsed=received%3600000;
          if(Math.floor(started/3600000)!==Math.floor(received/3600000)
            || (value?.kind==='hot' && (started%3600000<300000)!==(elapsed<300000))){
            read();
            return;
          }
          if(!Array.isArray(value?.items)||value.items.length>545||!['hot','recent'].includes(value.kind))throw new Error();
          window.clearTimeout(timer);
          setFeed(value);
          // A delayed scheduler can leave last hour's ranking valid for
          // five minutes. Recheck at that boundary before it can go stale.
          const next=value.kind==='hot'&&elapsed<300000?300000:3602000;
          timer=window.setTimeout(read,next-elapsed);
        }).catch(()=>{if(!controller.signal.aborted){window.clearTimeout(timer);setFeed('error');}});
    }
    function restore(event:PageTransitionEvent){if(event.persisted)read();}
    read();
    document.addEventListener('visibilitychange',read);
    window.addEventListener('pagehide',clear);
    window.addEventListener('pageshow',restore);
    return ()=>{clear();document.removeEventListener('visibilitychange',read);
      window.removeEventListener('pagehide',clear);window.removeEventListener('pageshow',restore);};
  },[attempt]);
  if(!feed)return <p role="status">Loading lineups…</p>;
  if(feed==='error')return <p role="status">Lineups are temporarily unavailable. <button type="button" className="discover-reset"
    onClick={()=>retry(n=>n+1)}>Try again</button></p>;
  return <RankedRows key={JSON.stringify([filter.title,filter.date,status])} feed={feed} filter={filter}/>;
}
