'use client';
import React, {useEffect,useRef,useState} from 'react';
import type {projectCreatorReport} from '../serverCreatorReport';

type Report=ReturnType<typeof projectCreatorReport>;
export function CreatorReportBody({report}:{report:Report}){
  const {total,players,leaders}=report;
  return <>
    <p>{total.toLocaleString()} eligible {total===1?'finish':'finishes'} · Creator plays excluded</p>
    <h3>Batting order</h3>
    <table>
      <thead><tr><th>AB</th><th>Player</th><th>Correct</th></tr></thead>
      <tbody>{players.map((player,i)=><tr key={i}>
        <td>{i+1}</td><th scope="row">{player.name}</th>
        <td>{total===0?'—':<>{Math.round(player.correct*100/total)}%<small>{player.correct} of {total}</small></>}</td>
      </tr>)}</tbody>
    </table>
    <h3>Leaderboard</h3>
    {!total?<p>No eligible finishes yet.</p>:<>
      {total>10&&<p>Top 10 of {total.toLocaleString()}</p>}
      <table>
        <thead><tr><th>Rank</th><th>Player</th><th>Points</th></tr></thead>
        <tbody>{leaders.map((entry,i)=><tr key={i}>
          <td>{entry.rank}</td><th scope="row">{entry.name??'Anonymous'}</th><td>{entry.points}</td>
        </tr>)}</tbody>
      </table>
    </>}
  </>;
}

export function CreatorReport({puzzleId,owner,title}:{puzzleId:string;owner:string;title:string}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [opened,setOpened]=useState(false);
  const [report,setReport]=useState<Report|null>(null);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(!opened)return;
    const node=dialog.current;
    const controller=new AbortController();
    let live=true;
    function close(){
      live=false;
      controller.abort();
      node?.close();
      setOpened(false);setReport(null);
    }
    function visibility(){if(document.visibilityState!=='visible')close();}
    node?.addEventListener('close',close);
    window.addEventListener('blur',close);
    window.addEventListener('pagehide',close);
    document.addEventListener('visibilitychange',visibility);
    const timer=window.setTimeout(()=>controller.abort(),10000);
    void (async()=>{
      try{
        const response=await fetch('/api/account/creator-report',{cache:'no-store',credentials:'same-origin',
          signal:controller.signal,headers:{'x-creator-lineup':puzzleId,'x-creator-context':owner}});
        if(!response.ok)throw new Error();
        const data:Report=await response.json();
        if(live&&!controller.signal.aborted&&node?.open)setReport(data);
      }catch{if(live)setFailed(true);}
      finally{window.clearTimeout(timer);}
    })();
    return ()=>{
      live=false;controller.abort();window.clearTimeout(timer);
      node?.removeEventListener('close',close);
      window.removeEventListener('blur',close);
      window.removeEventListener('pagehide',close);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[opened,puzzleId,owner]);
  return <>
    <button className="creator-account-secondary" type="button" aria-haspopup="dialog" onClick={()=>{
      setReport(null);setFailed(false);dialog.current?.showModal();setOpened(true);
    }}>View lineup &amp; stats</button>
    <dialog ref={dialog} className="creator-report" aria-label="Private lineup report">
      <header><strong>Creator only</strong><button type="button" className="creator-account-secondary"
        onClick={()=>dialog.current?.close()}>Close</button></header>
      <h2>{title}</h2>
      {report?<CreatorReportBody report={report}/>:failed?<p role="alert">Report unavailable. Check that you’re signed in as the creator and reopen the report.</p>:<p role="status">Loading lineup…</p>}
    </dialog>
  </>;
}
