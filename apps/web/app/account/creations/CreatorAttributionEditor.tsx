'use client';
import React,{useEffect,useRef,useState,type JSX} from 'react';
import { parseCompletionDisplayName } from '@initial-baseball/shared';

function decode(value:unknown):string|null{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==1||!Object.hasOwn(value,'alias'))throw new Error('Invalid attribution.');
  const alias=(value as Record<string,unknown>).alias;
  if(alias===null)return null;
  const parsed=parseCompletionDisplayName(alias);
  if(!parsed.ok||parsed.displayName!==alias)throw new Error('Invalid attribution.');
  return parsed.displayName;
}
export function CreatorAttributionEditor({puzzleId,onOwnerLost}:{
  puzzleId:string;onOwnerLost?:(()=>void)|undefined;
}):JSX.Element|null{
  const [saved,setSaved]=useState<string|null>(null);
  const [status,setStatus]=useState<'loading'|'ready'|'saving'|'unavailable'>('loading');
  const [message,setMessage]=useState<string|null>(null);
  const active=useRef<AbortController|null>(null);
  const lost=useRef(onOwnerLost);
  useEffect(()=>{lost.current=onOwnerLost;},[onOwnerLost]);
  function check(response:Response,c:AbortController){
    if(c.signal.aborted||active.current!==c)throw new Error('Stale attribution.');
    if([401,403,404,409].includes(response.status))lost.current?.();
    if(!response.ok)throw new Error('Unavailable.');
  }
  const endpoint='/api/account/creations/'+encodeURIComponent(puzzleId)+'/attribution';
  useEffect(()=>{
    const c=new AbortController();active.current=c;
    setStatus('loading');setMessage(null);setSaved(null);
    void fetch(endpoint,{credentials:'same-origin',cache:'no-store',signal:c.signal}).then(async r=>{
      check(r,c);
      const alias=decode(await r.json());
      if(!c.signal.aborted){setSaved(alias);setStatus('ready');}
    }).catch(()=>{if(!c.signal.aborted)setStatus('unavailable');});
    return()=>{active.current?.abort();c.abort();};
  },[endpoint]);
  async function remove(){
    const alias=null;
    if(status!=='ready')return;
    const c=new AbortController();active.current?.abort();active.current=c;
    setStatus('saving');setMessage(null);
    try{
      const r=await fetch(endpoint,{method:'POST',credentials:'same-origin',signal:c.signal,
        headers:{'content-type':'application/json'},body:JSON.stringify({alias})});
      check(r,c);
      const returned=decode(await r.json());
      if(returned!==alias)throw new Error('Invalid attribution.');
      if(!c.signal.aborted){setSaved(returned);setStatus('ready');
        setMessage('Name removed.');}
    }catch{if(!c.signal.aborted){setStatus('unavailable');setMessage('Could not confirm the change. Reopen to check your saved choice.');}}
  }
  if(status==='unavailable')return <p role="alert">{message??'Could not check the public name on this friend link. Close and reopen sharing to retry.'}</p>;
  if(status==='loading')return <p role="status">Checking sharing settings…</p>;
  if(!saved)return <p role="status">{message??'No public name on the friend link.'}</p>;
  return <div className="custom-creator-attribution">
    <p>Friend link shows {saved}</p>
    <button type="button" className="button-secondary" disabled={status!=='ready'} onClick={()=>void remove()}>Remove public name</button>
    {message&&<p role="status">{message}</p>}
  </div>;
}
