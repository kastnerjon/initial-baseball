// Read-only evaluator of private operator observations. No network, provider clients, secrets or writes.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function assess(input, now=Date.now()) {
  const fmt = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'});
  const day = ms => {const p=Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day};
  const addDays=(d,n)=>{const t=new Date(d+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10)};
  const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&addDays(d,0)===d;
  const timestamp=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:[0-5]\d)$/.test(s)&&validDate(s.slice(0,10))?Date.parse(s):NaN;
  const fresh=s=>Number.isFinite(timestamp(s))&&timestamp(s)>=now-300000&&timestamp(s)<=now+30000&&day(timestamp(s))===day(now);
  const today=day(now), errors=[];
  const {binding:b,capabilities:c,calendar:k}=input??{};
  const hold=()=>({status:'HOLD',today,errors,firstGap:null,contiguousDays:null});
  if(b?.databaseProject!=='iklbnlicgsxxhaoiscor'||b?.supabaseUrl!=='https://iklbnlicgsxxhaoiscor.supabase.co'||
    b?.vercelProject!=='prj_qRI3hNsJN8OI6POV2TF0R6YyBYuo'||
    b?.branch!=='qa/official-daily-bd26d456'||b?.target!=='preview')errors.push('binding: verify exact isolated project and protected Preview; never use production');
  if(!/^[0-9a-f]{40}$/.test(b?.expectedHead??'')||b?.head!==b?.expectedHead||
    !/^dpl_[A-Za-z0-9]+$/.test(b?.deploymentId??'')||b?.deploymentState!=='READY'||!fresh(b?.observed_at))
    errors.push('deployment: verify fresh exact-head protected READY deployment');
  if(!fresh(c?.observed_at))errors.push('capabilities: obtain fresh probe');
  for(const key of ['editorial','prepared_column','revision_writer','authoritative_reader','release_cutoff','prepared_cutoff'])
    if(c?.[key]!==true)errors.push('migration: missing or unverified '+key);
  if(b?.releaseMode!=='prepared'||!validDate(b?.requiredFrom)||b.requiredFrom>today)
    errors.push('policy: verify active prepared cutoff');
  for(const key of ['ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED','ORIGINAL_PRIMARY_ARCHIVE_REPLAY_ENABLED',
    'OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED','OFFICIAL_DAILY_COMPETITIVE_NEW_STARTS_ENABLED',
    'OFFICIAL_DAILY_COMPETITIVE_UI_QA','OFFICIAL_DAILY_EDITION_COMPETITIVE_HTTP_ENABLED'])
    if(b?.flags?.[key]!=='true')errors.push('flag: missing or unverified '+key);
  if(b?.expectedFeatured!==undefined&&(!['true','false'].includes(b.expectedFeatured)||b.flags?.FEATURED_LINEUP_TICKER_ENABLED!==b.expectedFeatured))
    errors.push('flag: ticker differs from expected setting');
  if(!fresh(k?.observed_at)||k?.pacific_date!==today||!Array.isArray(k?.rows))
    errors.push('calendar: obtain fresh observations for current Pacific date');
  if(k?.release_from!==b?.requiredFrom||k?.prepared_from!==b?.requiredFrom)
    errors.push('policy: database and deployment cutoffs differ');
  if(errors.length)return hold();
  const rows=new Map();
  for(const row of k.rows){
    if(!validDate(row?.date)||row.date<today||row.date>addDays(today,30)){errors.push('calendar: malformed or out-of-window row');return hold()}
    const list=rows.get(row.date)??[];list.push(row);rows.set(row.date,list);
  }
  const gaps=[];
  for(let n=0;n<=30;n++){
    const date=addDays(today,n), list=rows.get(date)??[],row=list[0];
    let reason=null;
    if(list.length!==1)reason=list.length?'duplicate-date':'missing-date';
    else if(row.status!=='scheduled')reason='not-scheduled';
    else if(!Number.isSafeInteger(row.revision)||row.revision<1||row.snapshot_revision!==String(row.revision))reason='stale-or-missing-revision';
    else if(row.metadata_ok!==true||row.roster_ok!==true)reason='invalid-snapshot-or-roster';
    else {const ms=timestamp(row.prepared_at);if(!Number.isFinite(ms)||ms>timestamp(k.observed_at)||day(ms)>=date)reason='not-prepared-before-date'}
    if(reason)gaps.push({date,reason});
  }
  const firstGap=gaps[0]??null;
  const contiguousDays=firstGap?Math.round((Date.parse(firstGap.date)-Date.parse(today))/86400000):31;
  const status=contiguousDays===0?'HOLD':contiguousDays<14?'REPLENISH':'READY';
  return {status,today,firstGap,contiguousDays,gaps,coverageThrough:contiguousDays?addDays(today,contiguousDays-1):null,
    targetThrough:addDays(today,30),action:status==='HOLD'?'Today not prepared: diagnose isolated QA; never backdate or bypass.'
      :status==='REPLENISH'?'Prepare future gaps through approved QA-only ticket operator and verify receipts.'
      :'Continue existing release gates; recheck before protected transfer.'};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try { const result=assess(JSON.parse(readFileSync(0,'utf8')));console.log(JSON.stringify(result,null,2));process.exitCode=result.status==='READY'?0:result.status==='REPLENISH'?2:1; }
  catch { console.error('HOLD: invalid or unreadable evidence; do not echo input.');process.exitCode=1; }
}
