'use client';
import type { DiscoverCompletions } from '../discoverCompletions';
import { useGameCreators } from './useGameCreators';
import React, { useEffect, useState } from 'react';
import { getPacificDailyDateString } from '../getPacificDailyDateString';
import { mergeGameProgress, action, gamePath, libraryCompletion, placement } from '../gameLibrary';
import { useGameLibrary } from '../useGameLibrary';
import { readBrowserCompletedGameHistory } from '../browserCompletedGameHistory';

export function LastPlace({owner,id}:{owner:string|null;id:string}) {
  const [value,setValue]=useState<string|null>(null);
  useEffect(()=>{setValue(placement(owner,id));},[owner,id]);
  return value ? <small className="games-place">{value}</small> : null;
}
export function MyGames({owner,completed=[],replay=false,datedMain=false,progress,retry}:{
  progress?:DiscoverCompletions|null|undefined; retry?:()=>void; datedMain?:boolean;replay?:boolean;owner:string|null;completed?:readonly string[]}) {
  const local=useGameLibrary(true,owner);
  const verified=progress?.accountId === owner ? progress : undefined;
  const games=mergeGameProgress(local,verified);
  const failed=progress !== undefined && !verified?.active;
  const [device,setDevice]=useState<string[]>([]);
  useEffect(()=>{
    if(owner!==null)return;
    function sync(){
      try {
        const history=readBrowserCompletedGameHistory(localStorage);
        if(history.status==='ready')setDevice(history.games.filter(libraryCompletion).map(game=>game.puzzleId));
      } catch { /* Optional history. */ }
    }
    sync();
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[owner]);
  const today=getPacificDailyDateString();
  const done=new Set(owner===null?device:completed);
  const active=games.filter(game=>gamePath(game,replay,today,datedMain) && game.state==='active'&&!done.has(game.id));
  const localFinish=games.filter(game=>game.state==='complete' && !done.has(game.id)
    && gamePath(game,replay,today,datedMain));
  const {names:creators}=useGameCreators([...active,...localFinish].filter(game=>game.date===null).map(game=>game.id));
  function rows(list:typeof games,empty:string) {
    return list.length ? <ul className="games-list">{list.map(game=>{
      const href=gamePath(game,replay,today,datedMain);
      if(!href)return null;
      const label=action(game);
      const content=<>
        <span className="games-info">
          <strong>{game.title}</strong>
          {game.date === null && creators[game.id] && <small>by {creators[game.id]}</small>}
          {label==='Resume' && <>
            <small>At bat {game.at} of {game.total}</small>
            <span className="games-progress" aria-hidden="true">
              {Array.from({length:game.total},(_,slot)=>
                <span key={slot} data-complete={slot < game.at - 1}/>)}
            </span>
          </>}
          {label==='View Results' && <LastPlace owner={owner} id={game.id}/>}
        </span>
        <b>{label} <span aria-hidden="true">›</span></b>
      </>;
      // Without the dated route, recheck the day at the moment of navigation.
      return <li key={game.id}>{href==='/' ? <button type="button" onClick={()=>{
        if (game.date===getPacificDailyDateString()) window.location.assign('/');
        else window.location.reload();
      }}>{content}</button> : <a href={href}>{content}</a>}</li>;
    })}</ul> : <p className="library-note">{empty}</p>;
  }
  return <div className="games-shelf">
    <section>
      <h2>In Progress</h2>
      {failed && <p role="status" className="library-note">Some games may be missing.{' '}
        <button type="button" className="button-secondary" onClick={retry}>Try again</button>
      </p>}
      {(!failed || active.length > 0) && rows(active,'Make a guess or use a hint to save your spot.')}
    </section>
    {localFinish.length>0 && <section><h2>Finished on this device</h2>
      <p className="library-note">Open a scorecard to check its save status.</p>
      {rows(localFinish,'')}
    </section>}
  </div>;
}
