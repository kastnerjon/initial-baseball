'use client';
import React, { useEffect, useRef, useState } from 'react';

type Props = {
  puzzleId:string;
  title:string;
  context:string;
  onRecheck:()=>void;
  onFinish:(deleted:boolean)=>void;
};

export function DeleteCreatorLineup({puzzleId,title,context,onRecheck,onFinish}:Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  const active=useRef<AbortController|null>(null);
  const [busy,setBusy]=useState(false);
  const [uncertain,setUncertain]=useState(false);
  useEffect(()=>()=>{ active.current?.abort(); active.current=null; },[]);

  async function confirm(){
    if(active.current || !dialog.current?.open)return;
    const controller=new AbortController();
    active.current=controller;
    const timer=window.setTimeout(()=>controller.abort(),12000);
    setBusy(true);
    setUncertain(false);
    try {
      const response=await fetch('/api/account/creator-report',{
        method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',signal:controller.signal,
        headers:{'x-creator-action':'delete','x-creator-lineup':puzzleId,'x-creator-management':context},
      });
      if(active.current!==controller || controller.signal.aborted)throw new Error();
      if([401,403,404,409].includes(response.status)){
        dialog.current?.close();
        onFinish(false);
        return;
      }
      if(response.status!==200 || (await response.json())?.deleted!==true ||
        controller.signal.aborted || active.current!==controller)throw new Error();
      dialog.current?.close();
      onFinish(true);
    } catch {
      if(active.current===controller)setUncertain(true);
    } finally {
      window.clearTimeout(timer);
      if(active.current===controller){active.current=null;setBusy(false);}
    }
  }

  return <>
    <button type="button" className="creator-account-secondary creator-delete" aria-haspopup="dialog"
      onClick={()=>dialog.current?.showModal()}>Delete lineup</button>
    <dialog ref={dialog} className="creator-delete-dialog" aria-labelledby="creator-delete-title"
      aria-describedby="creator-delete-name creator-delete-detail"
      onClose={()=>{if(uncertain)onRecheck();}} onCancel={event=>{
        if(active.current)event.preventDefault();
      }}>
      <h2 id="creator-delete-title">Delete this lineup?</h2>
      <strong id="creator-delete-name">{title}</strong>
      <p id="creator-delete-detail">This lineup will no longer be available to new players. Existing games and results will be preserved.</p>
      {uncertain && <p role="alert">We couldn’t confirm deletion. It’s safe to retry or check My Creations.</p>}
      <div>
        <button type="button" className="creator-account-secondary" disabled={busy}
          onClick={()=>dialog.current?.close()}>Cancel</button>
        <button type="button" className="creator-account-primary creator-delete" disabled={busy}
          onClick={()=>void confirm()}>{busy?'Deleting…':uncertain?'Retry deletion':'Delete lineup'}</button>
      </div>
    </dialog>
  </>;
}
