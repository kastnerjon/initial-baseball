'use client';
import React,{useId,type ReactNode} from 'react';
import { ScoreBreakdownChart } from './ScoreBreakdownChart';
import type {ScoreBars} from '../atBatBars';

type Props={
  data:ScoreBars|null; label:string; name:ReactNode; before?:ReactNode; children:ReactNode;
  peers?:boolean; detail?:ReactNode; className?:string; columns:number; number:number;
  active:number|null; select:(value:number|null)=>void;
};

export function ScoreBreakdownRow({data,label,name,before,children,peers=false,detail,className,columns,number,active,select}:Props){
  const id=useId();
  const expandable = data != null || detail != null;
  const open = expandable && active === number;
  const toggle=()=>select(open?null:number);
  return <>
    <tr className={className} data-slot={number%2} data-chart={expandable?'available':undefined}
      onClick={expandable?toggle:undefined}>
      {before}
      <th scope="row" aria-label={label}>{expandable?
        <button type="button" className="ab-toggle" aria-expanded={open}
          aria-label={label+', score distribution'} aria-controls={open?id:undefined}>
          {name}
        </button>:name}</th>
      {children}
    </tr>
    {open&&<tr className="ab-detail"><td colSpan={columns}>
      {data ? <ScoreBreakdownChart peers={peers} id={id} data={data} label={label+' score distribution'} />
        : <div id={id} role="region" aria-label={`At-bat ${number} score distribution`}>{detail}</div>}
    </td></tr>}
  </>;
}
