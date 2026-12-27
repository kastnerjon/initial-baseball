import 'server-only';
import {scoreBars} from './atBatBars';
import {parseCompletionDisplayName} from '@initial-baseball/shared';
import {getCanonicalDailyPlayer} from './canonicalDailyPlayerLookup';

function invalid(): never { throw new Error('Creator report unavailable'); }
function row(value:unknown):Record<string,unknown>{
  if (!value || typeof value!=='object' || Array.isArray(value)) return invalid();
  return value as Record<string,unknown>;
}
function count(value:unknown,max=Number.MAX_SAFE_INTEGER):number {
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0||value>max)return invalid();
  return value;
}

/** Project explicitly. No player IDs, credentials, account identifiers or individual guesses. */
export function projectCreatorReport(payload:unknown){
  const data=row(payload);
  const total=count(data.total);
  if(!Array.isArray(data.players)||data.players.length<1||data.players.length>10||
    !Array.isArray(data.leaders)||data.leaders.length!==Math.min(10,total)) return invalid();
  const players=data.players.map((item:unknown)=>{
    const p=row(item);
    if(typeof p.id!=='string'||!p.id||p.id.length>200)return invalid();
    const player=getCanonicalDailyPlayer(p.id);
    const name=player?.displayName||player?.fullName||'Name unavailable';
    const average=p.average;
    if(average!==null&&(total===0||typeof average!=='number'||!Number.isFinite(average)||average<0||average>4))return invalid();
    const chart=average===null?null:scoreBars(p.histogram,total);
    return {name,average:average as number|null,...(chart?{chart}:{})};
  });
  let previous=Infinity,rank=0;
  const leaders=data.leaders.map((item:unknown,index:number)=>{
    const entry=row(item);
    const points=entry.points;
    if(typeof points!=='number'||!Number.isSafeInteger(points*2)||points<0||
      points>players.length*4||points>previous)return invalid();
    if(points<previous) rank=index+1;
    if(entry.rank!==rank)return invalid();
    previous=points;
    let name:string|null=null;
    if(entry.name!==null){
      if(typeof entry.name!=='string')return invalid();
      const parsed=parseCompletionDisplayName(entry.name);
      if(!parsed.ok||parsed.displayName!==entry.name)return invalid();
      name=parsed.displayName;
    }
    return {name,points,rank};
  });
  const {title,issuedAt,average}=data;
  if(typeof title!=='string'||typeof issuedAt!=='string'||!Number.isFinite(Date.parse(issuedAt)))return invalid();
  if(total===0?average!==null:typeof average!=='number'||!Number.isFinite(average)||average<0||average>players.length*4)return invalid();
  const parsed=parseCompletionDisplayName(data.username);
  const username=parsed.ok&&parsed.displayName===data.username?parsed.displayName:null;
  return {username,title,issuedAt,average:average as number|null,total,players,leaders};
}
