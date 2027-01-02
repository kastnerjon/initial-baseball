'use client';

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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

const feedMax=545;
const rowControls='a,button[aria-haspopup]';
type Position = {limit:number; y:number; owner?:string|null; focus?:{id:string;control:number}};
type ReturnPoint = {saved:Position|null; capture:(()=>void)|null};

// Only public, unfiltered-by-progress coordinates can cross documents. The
// browser entry already owns the query. Never serialize an owner or game.
function historyPosition():Position|null {
  try {
    const value=history.state?.ibRanked;
    if(value && Number.isInteger(value.limit) && value.limit>=30 && value.limit<feedMax+30 && value.limit%30===0
      && Number.isFinite(value.y) && value.y>=0) return {limit:value.limit,y:value.y};
  } catch { /* A restricted history still supports in-memory return. */ }
  return null;
}

function useRankedPage(point:ReturnPoint, owner:string|null|undefined, rows:{item:RankedItem}[], verified:boolean) {
  const [limit,setLimit]=useState(30);
  const list=useRef<HTMLUListElement>(null);
  const next=useRef<number|null>(null);
  useLayoutEffect(()=>{
    const ul=list.current;
    if(!ul){
      if(verified)point.saved=null;
      setLimit(30);
      return;
    }
    const saved=point.saved;
    if(saved && saved.owner===owner){
      if(limit!==saved.limit){setLimit(saved.limit);return;}
      if(saved.y>0) window.scrollTo(0,saved.y);
      if(saved.focus && document.activeElement===document.body)
        next.current=rows.findIndex(row=>row.item.puzzleId===saved.focus?.id);
    }else if(saved)setLimit(30);
    point.saved=null;
    if(next.current!==null){
      ul.children[next.current]?.querySelectorAll<HTMLElement>(rowControls)[saved?.focus?.control??0]?.focus({preventScroll:!!saved});
      next.current=null;
    }
    const capture=()=>{
      const index=Array.from(ul.children).findIndex(li=>li.contains(document.activeElement));
      const id=rows[index]?.item.puzzleId;
      const control=id?Array.from(ul.children[index]!.querySelectorAll(rowControls)).findIndex(el=>el===document.activeElement):-1;
      point.saved={limit,y:window.scrollY,...(owner!==undefined?{owner}:{}),...(id&&control>=0?{focus:{id,control}}:{})};
    };
    point.capture=capture;
    // A private match list can collapse on blur before pagehide arrives.
    const events=owner===undefined?[]:['blur','focus','online'];
    const beforeSession=(event:Event)=>{if(event.target===event.currentTarget)capture();};
    events.forEach(name=>window.addEventListener(name,beforeSession,true));
    return ()=>{
      point.capture=null;
      events.forEach(name=>window.removeEventListener(name,beforeSession,true));
    };
  });
  function more(event:React.MouseEvent<HTMLButtonElement>){
    if(!event.detail)next.current=limit;
    setLimit(limit+30);
  }
  return {limit,more,list};
}

// Rank is assigned on the server after public admission. Neither searching,
// changing status nor paging should renumber a surviving game.
function RankedRows({feed,filter,point}:{feed:Feed;filter:DiscoverFilter;point:ReturnPoint}) {
  const status=useDiscoverStatus()?.value??'';
  const fresh=status==='unplayed';
  const suffix=useStatusSuffix();
  const {games,allowLocal,completed,progress,customStatus,unplayed,accountId}=useDiscoverGames();
  const official=useMemo(()=>feed.items.flatMap((item):OfficialDiscoverRow[]=>{
    if('creator' in item)return [];
    const {puzzleId,puzzleDate,puzzleNumber,href,title,primary}=item;
    return [{date:puzzleDate,href,title,status:primary?'Play / resume':'Scored play',
      identity:{puzzleId,puzzleDate,puzzleNumber}}];
  }),[feed]);
  const index=useMemo(()=>new Map(official.map(row=>[row.identity!.puzzleId,row])),[official]);
  const local=useLocalOfficialHistory(official,true,progress.guest&&progress.cutoff?progress.cutoff:null,
    fresh?unplayed.scope:undefined,fresh?progress.cutoff:undefined);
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
  const paging=useRankedPage(point,status?accountId:undefined,rows,!status||(!pending&&progress.known&&!unplayed.errorShown));
  function render({item,action,day,href}:typeof rows[number]){
    const creator='creator' in item;
    const byline=creator?{name:item.creator,href:'/archive?tab=community&creator='+encodeURIComponent(item.creatorKey)+suffix}:undefined;
    const plays=feed.kind==='hot' && item.plays!==null ? playCount(item.plays)+' in 24h'
      : feed.kind==='recent' && item.lifetimePlays!==undefined ? playCount(item.lifetimePlays) : '';
    const summary=[plays,creator?'':'Official',label.format(Date.parse(day))].filter(Boolean).join(' · ');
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
      <UnplayedList label={title} items={rows} id={row=>row.item.puzzleId} render={render} pending={pending} paging={paging}
        guest={progress.guest} community={false} errorShown={unplayed.errorShown}
        unavailable={unplayed.dailyMissing||unplayed.customMissing||local.failed||incompleteHistory}/>:
      <>
        {status?<ProgressNote pending={pending} incomplete={progress.incomplete||incompleteHistory} count={rows.length}/>:!rows.length&&<p role="status">No matching lineups.</p>}
        {!!rows.length&&<ul ref={paging.list} role="list" className="lineup-list" aria-label={title}>{rows.slice(0,paging.limit).map(render)}</ul>}
        {rows.length>paging.limit&&<button type="button" className="discover-reset" onClick={paging.more}>More lineups →</button>}
      </>}
  </>;
}

// A public, no-cookie read shared by all local filters. Discard listings on
// background and page-cache return. Refresh on the hour even in an open tab.
export function RankedLineups({filter}:{filter:DiscoverFilter}){
  const [attempt,retry]=useState(0);
  const [feed,setFeed]=useState<Feed|'error'|null>(null);
  const status=useDiscoverStatus()?.value;
  const view=JSON.stringify([filter.title,filter.date,filter.order,status]);
  const point=useRef<ReturnPoint>({saved:null,capture:null});
  useLayoutEffect(()=>{
    point.current.saved=historyPosition();
  },[]);
  useLayoutEffect(()=>()=>{point.current.saved=null;},[view]);
  useEffect(()=>{
    let active:AbortController|undefined;
    let timer:number;
    function clear(){
      point.current.capture?.();
      active?.abort();active=undefined;window.clearTimeout(timer);setFeed(null);
    }
    function leave(){
      clear();
      const saved=point.current.saved;
      if(saved && saved.owner===undefined){
        try {history.replaceState({...history.state,ibRanked:{limit:saved.limit,y:saved.y}},'');}
        catch { /* In-memory return still works. */ }
      }
    }
    function back(){
      point.current.capture=null;
      point.current.saved=historyPosition();
      read();
    }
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
          if(!Array.isArray(value?.items)||value.items.length>feedMax||!['hot','recent'].includes(value.kind))throw new Error();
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
    window.addEventListener('pagehide',leave);
    window.addEventListener('popstate',back);
    window.addEventListener('pageshow',restore);
    return ()=>{clear();document.removeEventListener('visibilitychange',read);
      window.removeEventListener('pagehide',leave);window.removeEventListener('popstate',back);window.removeEventListener('pageshow',restore);};
  },[attempt]);
  if(!feed)return <p role="status">Loading lineups…</p>;
  if(feed==='error')return <p role="status">Lineups are temporarily unavailable. <button type="button" className="discover-reset"
    onClick={()=>retry(n=>n+1)}>Try again</button></p>;
  return <RankedRows key={view} point={point.current} feed={feed} filter={filter}/>;
}
