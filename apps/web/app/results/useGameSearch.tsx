'use client';
import React, { useState } from 'react';

export type GameSearchItem = {
  key: string; title: string; date: string; recordedAt?:string; type: 'daily'|'custom'|'themed'|'archive'|'classic';
  creator?: string | undefined; score: number; percentile: number | null;
};
const dateLabel = new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
function normalize(text:string) {
  return text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[#@,]/g,'').trim();
}

export function searchGames(items:GameSearchItem[],query:string,type:string,sort:string) {
  const number=query.match(/#\s*(\d+)\b/);
  const phrase=normalize(query.replace(/#\s*\d+\b/,''));
  const calendar=phrase.match(/^([a-z]{3,9})\s+(\d{1,2})(?:\s+(\d{4}))?$/);
  const numeric=phrase.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
  return items.filter(item=>{
    if(type!=='all' && item.type!==type)return false;
    if(number && item.title.match(/#\s*(\d+)\b/)?.[1]!==number[1])return false;
    if(!phrase)return true;
    const d=new Date(item.date);
    const valid=Number.isFinite(+d);
    const month=valid?dateLabel.format(d).split(' ')[0]!.toLowerCase():'';
    if(numeric)return valid && Number(numeric[1])===d.getUTCMonth()+1 && Number(numeric[2])===d.getUTCDate()
      && (!numeric[3] || +numeric[3]===d.getUTCFullYear());
    if(calendar && /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/.test(calendar[1]!))
      return valid && month.startsWith(calendar[1]!) && Number(calendar[2])===d.getUTCDate()
        && (!calendar[3] || +calendar[3]===d.getUTCFullYear());
    const label=normalize([item.title,item.creator].join(' '));
    return phrase.split(/\s+/).every(term=>label.includes(term)
      || month.startsWith(term) || (valid && d.toISOString().slice(0,10).startsWith(term)));
  }).sort((a,b)=>{
    const recent=Date.parse(b.recordedAt??b.date)-Date.parse(a.recordedAt??a.date);
    if(sort==='score')return b.score-a.score || recent;
    if(sort==='percentile')return (b.percentile??-1)-(a.percentile??-1) || recent;
    return sort==='oldest' ? -recent : recent;
  }).map(item=>item.key);
}

export function useGameSearch(items:GameSearchItem[],pending=false,allowPercentile=true,partial=false) {
  const input = React.useRef<HTMLInputElement>(null);
  function clearQuery() {
    setQuery('');
    input.current?.focus();
  }
  const [query,setQuery]=useState('');
  const [type,setType]=useState('all');
  const [sort,setSort]=useState('newest');
  const active=!!query.trim() || type!=='all' || sort!=='newest';
  const keys=searchGames(items,query,type,sort);
  const controls=<div className="games-search">
    <input ref={input} type="search" aria-label="Search games by lineup, creator or date" placeholder="Search by lineup, creator or date"
      value={query} onChange={event=>setQuery(event.target.value)}/>
    <select aria-label="Filter games" value={type} onChange={event=>setType(event.target.value)}>
      <option value="all">All games</option><option value="daily">Daily Nine</option>
      {items.some(item=>item.type==='themed') && <option value="themed">Themed</option>}
      {items.some(item=>item.type==='archive') && <option value="archive">Archive</option>}
      {items.some(item=>item.type==='classic') && <option value="classic">Classic</option>}
      <option value="custom">Custom</option>
    </select>
    <select aria-label="Sort games" value={sort} onChange={event=>setSort(event.target.value)}>
      <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
      <option value="score">Highest score</option>
      {allowPercentile && <option value="percentile">Highest percentile</option>}
    </select>
    {(active || query.length > 0) && <div className="games-search-feedback"><span role="status">{partial?'Partial results · retry below':pending?'Searching…':keys.length?keys.length+' matching '+(keys.length===1?'game':'games'): 'No matching games'}</span>
      {query && <button type="button" onClick={clearQuery}>Clear search</button>}
      {(type!=='all' || sort!=='newest') && <button type="button"
        onClick={()=>{clearQuery();setType('all');setSort('newest');}}>Reset all</button>}
    </div>}
  </div>;
  return {keys,controls,active,sort,resetKey:JSON.stringify([query,type,sort])};
}
