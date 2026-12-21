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
export function CreatorAttributionEditor({puzzleId}:{puzzleId:string}):JSX.Element{
  const [open,setOpen]=useState(false);
  const [draft,setDraft]=useState('');
  const [saved,setSaved]=useState<string|null>(null);
  const [status,setStatus]=useState<'loading'|'ready'|'saving'|'unavailable'>('loading');
  const [message,setMessage]=useState<string|null>(null);
  const active=useRef<AbortController|null>(null);
  const endpoint='/api/account/creations/'+encodeURIComponent(puzzleId)+'/attribution';
  useEffect(()=>{
    if(!open)return;
    const c=new AbortController();active.current=c;
    setStatus('loading');setMessage(null);setSaved(null);setDraft('');
    void fetch(endpoint,{credentials:'same-origin',signal:c.signal}).then(async r=>{
      if(!r.ok)throw new Error('Unavailable.');
      const alias=decode(await r.json());
      if(!c.signal.aborted){setSaved(alias);setDraft(alias??'');setStatus('ready');}
    }).catch(()=>{if(!c.signal.aborted)setStatus('unavailable');});
    return()=>{active.current?.abort();c.abort();};
  },[endpoint,open]);
  async function write(alias:string|null){
    if(status!=='ready')return;
    const c=new AbortController();active.current?.abort();active.current=c;
    setStatus('saving');setMessage(null);
    try{
      const r=await fetch(endpoint,{method:'POST',credentials:'same-origin',signal:c.signal,
        headers:{'content-type':'application/json'},body:JSON.stringify({alias})});
      if(!r.ok)throw new Error('Unavailable.');
      const returned=decode(await r.json());
      if(returned!==alias)throw new Error('Invalid attribution.');
      if(!c.signal.aborted){setSaved(returned);setDraft(returned??'');setStatus('ready');
        setMessage(returned===null?'Creator credit removed.':'Creator credit saved.');}
    }catch{if(!c.signal.aborted){setStatus('unavailable');setMessage('Could not confirm the change. Reopen to check your saved choice.');}}
  }
  const parsed=parseCompletionDisplayName(draft);
  return <div className="custom-creator-attribution">
    <button type="button" className="button-secondary" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?'Close creator credit':'Creator credit'}</button>
    {open&&<div>
      <p>Optional display alias shown to anyone with this lineup’s friend link. It is not verified identity or an account nickname. Remove it whenever you want.</p>
      {status==='loading'?<p role="status">Loading creator credit…</p>:
        status==='unavailable'?<p role="alert">{message??'Creator credit unavailable. Reopen to try again.'}</p>:
        <form onSubmit={event=>{event.preventDefault();if(parsed.ok)void write(parsed.displayName);}}>
          <label>Creator alias <input type="text" maxLength={32} value={draft} autoComplete="off"
            onChange={event=>{if('value' in event.target&&typeof event.target.value==='string')setDraft(event.target.value);}}
            disabled={status==='saving'}/></label>
          <button type="submit" className="button-primary" disabled={status==='saving'||!parsed.ok}>Save alias</button>
          <button type="button" className="button-secondary" disabled={status==='saving'||saved===null} onClick={()=>void write(null)}>Remove credit</button>
          {message&&<p role="status">{message}</p>}
        </form>}
    </div>}
  </div>;
}
