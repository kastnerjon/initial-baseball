'use client';
import React,{useId,type ReactNode} from 'react';
import { ScoreBreakdownChart } from './ScoreBreakdownChart';
import type {ScoreBars} from '../atBatBars';

type Props={
  data:ScoreBars|null; label:string; name:ReactNode; before?:ReactNode; children:ReactNode;
  className?:string; columns:number; number:number;
  active:number|null; select:(value:number|null)=>void;
};

export function ScoreBreakdownRow({data,label,name,before,children,className,columns,number,active,select}:Props){
  const id=useId();
  const open=!!data&&active===number;
  const toggle=()=>select(open?null:number);
  return <>
    <tr className={className} data-slot={number%2} data-chart={data?'available':undefined}
      onClick={data?toggle:undefined}>
      {before}
      <th scope="row" aria-label={label}>{data?
        <button type="button" className="ab-toggle" aria-expanded={open}
          aria-label={label+', score distribution'} aria-controls={open?id:undefined}>
          {name}
        </button>:name}</th>
      {children}
    </tr>
    {open&&data&&<tr className="ab-detail"><td colSpan={columns}>
      <ScoreBreakdownChart id={id} data={data} label={label+' score distribution'} />
    </td></tr>}
  </>;
}
