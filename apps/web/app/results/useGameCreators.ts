'use client';
import { useEffect, useRef, useState } from 'react';
import { parseCompletionDisplayName } from '@initial-baseball/shared';

type Names = Record<string,string>;

export function useGameCreators(ids: string[]) {
  const key=[...new Set(ids)].sort().join(',');
  const cache=useRef(new Map<string,string|null>());
  const [state,setState]=useState<{key:string;names:Names}|null>(null);
  useEffect(()=>{
    if(!key)return;
    const abort=new AbortController();
    async function lookup(){
      const names:Names={};
      const all=key.split(',');
      const list=all.filter(id=>!cache.current.has(id));
      for(const id of cache.current.keys())if(!all.includes(id))cache.current.delete(id);
      for(let index=0;index<list.length;index+=50){
        const batch=list.slice(index,index+50);
        try {
          const response=await fetch('/api/custom-lineup/creators',{
            method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(batch),
            signal:abort.signal,credentials:'omit',cache:'no-store',referrerPolicy:'origin',
          });
          if(!response.ok)break;
          const data=await response.json();
          if(abort.signal.aborted)return;
          for(const id of batch){
            const name=parseCompletionDisplayName(data[id]);
            cache.current.set(id,name.ok?name.displayName:null);
          }
        } catch {break;}
      }
      for(const id of all){const value=cache.current.get(id);if(value)names[id]=value;}
      if(!abort.signal.aborted)setState({key,names});
    }
    void lookup();
    return ()=>abort.abort();
  },[key]);
  return {names:state?.names??{},pending:!!key && state?.key!==key};
}
