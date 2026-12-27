'use client';
import React, { useState } from 'react';

export type GameSearchItem = {
  key: string; title: string; date: string; type: 'daily'|'custom'|'themed';
  creator?: string | undefined; score: number; percentile: number | null;
};
const dateLabel = new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
function normalize(text:string) {
  return text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[#@,]/g,'').trim();
}

export function searchGames(items:GameSearchItem[],query:string,type:string,sort:string) {
  const terms=normalize(query).split(/\s+/);
  return items.filter(item=>{
    if(type!=='all' && item.type!==type)return false;
    if(!query)return true;
    const d=new Date(item.date);
    const date=Number.isFinite(+d) ? [d.toISOString().slice(0,10),dateLabel.format(d),
      d.toLocaleDateString('en-US',{timeZone:'UTC'}),d.toLocaleDateString('en-US',{timeZone:'UTC',month:'2-digit',day:'2-digit',year:'numeric'})].join(' ') : '';
    const label=normalize([item.title,item.creator,date].join(' '));
    return terms.every(term=>label.includes(term));
  }).sort((a,b)=>{
    const recent=Date.parse(b.date)-Date.parse(a.date);
    if(sort==='score')return b.score-a.score || recent;
    if(sort==='percentile')return (b.percentile??-1)-(a.percentile??-1) || recent;
    return sort==='oldest' ? -recent : recent;
  }).map(item=>item.key);
}

export function useGameSearch(items:GameSearchItem[],pending=false,allowPercentile=true) {
  const [query,setQuery]=useState('');
  const [type,setType]=useState('all');
  const [sort,setSort]=useState('newest');
  const active=!!query.trim() || type!=='all' || sort!=='newest';
  const keys=searchGames(items,query,type,sort);
  const controls=<div className="games-search">
    <input type="search" aria-label="Search games by lineup, creator or date" placeholder="Search by lineup, creator or date"
      value={query} onChange={event=>setQuery(event.target.value)}/>
    <select aria-label="Filter games" value={type} onChange={event=>setType(event.target.value)}>
      <option value="all">All games</option><option value="daily">Daily Nine</option>
      <option value="themed">Themed</option><option value="custom">Custom</option>
    </select>
    <select aria-label="Sort games" value={sort} onChange={event=>setSort(event.target.value)}>
      <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
      <option value="score">Highest score</option>
      {allowPercentile && <option value="percentile">Highest percentile</option>}
    </select>
    {active && <div role="status">{pending?'Searching…':keys.length?keys.length+' matching '+(keys.length===1?'game':'games'):'No matching games'}
      <button type="button" onClick={()=>{setQuery('');setType('all');setSort('newest');}}>Reset</button></div>}
  </div>;
  return {keys,controls,active,sort,resetKey:JSON.stringify([query,type,sort])};
}
