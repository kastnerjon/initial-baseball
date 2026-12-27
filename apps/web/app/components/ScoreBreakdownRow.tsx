'use client';
import React,{useId,type ReactNode} from 'react';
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
      <section id={id} aria-label={label+' score distribution'} className="ab-chart">
        <div className="ab-caption"><strong>Score distribution</strong>
          <span>{data.total.toLocaleString()} {data.total===1?'play':'plays'}</span>
        </div>
        {data.bars.map(({points,count,selected})=>{
          const pct=count*100/data.total;
          return <div key={points} className="ab-bar" data-own={selected||undefined}>
            <span>{points} {points===1?'pt':'pts'}{selected&&<b> · You</b>}</span>
            <span className="ab-track" aria-hidden="true"><i style={{width:pct+'%'}}/></span>
            <span title={count+' of '+data.total}>{pct>0&&pct<1?'<1':pct<100&&pct>99?'>99':Math.round(pct)}%</span>
          </div>;
        })}
      </section>
    </td></tr>}
  </>;
}
