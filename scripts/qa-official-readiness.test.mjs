import test from 'node:test';
import assert from 'node:assert/strict';
import { assess } from './qa-official-readiness.mjs';

function fixture(){
  const now=Date.parse('2026-12-18T08:05:00Z'),stamp=new Date(now).toISOString(),head='a'.repeat(40);
  const flags=Object.fromEntries(['ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED','ORIGINAL_PRIMARY_ARCHIVE_REPLAY_ENABLED',
    'OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED','OFFICIAL_DAILY_COMPETITIVE_NEW_STARTS_ENABLED',
    'OFFICIAL_DAILY_COMPETITIVE_UI_QA','OFFICIAL_DAILY_EDITION_COMPETITIVE_HTTP_ENABLED','FEATURED_LINEUP_TICKER_ENABLED'].map(x=>[x,'true']));
  const rows=Array.from({length:31},(_,i)=>{let d=new Date('2026-12-18T00:00:00Z');d.setUTCDate(d.getUTCDate()+i);return {
    date:d.toISOString().slice(0,10),status:'scheduled',revision:1,snapshot_revision:'1',prepared_at:'2026-12-17T23:59:59Z',metadata_ok:true,roster_ok:true}});
  return {now,input:{binding:{databaseProject:'iklbnlicgsxxhaoiscor',supabaseUrl:'https://iklbnlicgsxxhaoiscor.supabase.co',
    vercelProject:'prj_qRI3hNsJN8OI6POV2TF0R6YyBYuo',branch:'qa/official-daily-bd26d456',target:'preview',
    head,expectedHead:head,deploymentId:'dpl_Test',deploymentState:'READY',observed_at:stamp,releaseMode:'prepared',requiredFrom:'2026-12-09',flags,expectedFeatured:'true'},
    capabilities:{observed_at:stamp,editorial:true,prepared_column:true,revision_writer:true,authoritative_reader:true,release_cutoff:true,prepared_cutoff:true},
    calendar:{observed_at:stamp,pacific_date:'2026-12-18',release_from:'2026-12-09',prepared_from:'2026-12-09',rows}}};
}

const cases=[
  ["31 consecutive dates and year boundary",f=>{},r=>r.status==='READY'&&r.contiguousDays===31&&r.targetThrough==='2027-01-17'],
  ["missing current day",f=>f.input.calendar.rows.shift(),r=>r.status==='HOLD'&&r.firstGap.reason==='missing-date'],
  ["missing day 14 despite later dates",f=>f.input.calendar.rows.splice(13,1),r=>r.status==='REPLENISH'&&r.contiguousDays===13&&r.firstGap.date==='2026-12-31'],
  ["exact threshold",f=>f.input.calendar.rows.splice(14,1),r=>r.status==='READY'&&r.contiguousDays===14],
  ["stale revision",f=>f.input.calendar.rows[0].revision=2,r=>r.firstGap.reason==='stale-or-missing-revision'],
  ["same-day preparation",f=>f.input.calendar.rows[0].prepared_at='2026-12-18T08:00:00Z',r=>r.firstGap.reason==='not-prepared-before-date'],
  ["incorrect roster",f=>f.input.calendar.rows[0].roster_ok=false,r=>r.firstGap.reason==='invalid-snapshot-or-roster'],
  ["duplicate date",f=>f.input.calendar.rows.push({...f.input.calendar.rows[0]}),r=>r.firstGap.reason==='duplicate-date'],
  ["case-sensitive wrong hosting project",f=>f.input.binding.vercelProject="prj_qRI3hNsJN8OI6POV2TF0R6YyBYUo",r=>r.status==="HOLD"&&r.firstGap===null],
  ["wrong DB project",f=>f.input.binding.databaseProject='wrong',r=>r.status==='HOLD'&&r.firstGap===null],
  ["wrong URL",f=>f.input.binding.supabaseUrl='https://wrong.supabase.co',r=>r.status==='HOLD'&&r.firstGap===null],
  ["wrong head",f=>f.input.binding.head='b'.repeat(40),r=>r.status==='HOLD'],
  ["missing migration",f=>f.input.capabilities.revision_writer=false,r=>r.status==='HOLD'&&r.firstGap===null],
  ["unreadable flag",f=>delete f.input.binding.flags.ORIGINAL_PRIMARY_ARCHIVE_REPLAY_ENABLED,r=>r.status==='HOLD'],
  ["cutoff mismatch",f=>f.input.calendar.prepared_from='2026-12-10',r=>r.status==='HOLD'],
  ["stale observation",f=>f.input.calendar.observed_at='2026-12-18T07:59:59Z',r=>r.status==='HOLD'],
  ["Pacific rollover",f=>f.input.calendar.pacific_date='2026-12-17',r=>r.status==='HOLD'],
  ["unexpected ticker flag",f=>f.input.binding.expectedFeatured='false',r=>r.status==='HOLD'],
  ["invalid calendar date",f=>f.input.calendar.rows.push({date:'2026-02-30'}),r=>r.status==='HOLD']
];
for(const [name,mutate,expect] of cases) test(name,()=>{const f=fixture();mutate(f);const result=assess(f.input,f.now);assert.ok(expect(result),JSON.stringify(result));});

test('all observations must be from current Pacific date even within freshness window',()=>{const f=fixture();const now=Date.parse('2026-12-18T08:00:01Z');f.input.binding.observed_at='2026-12-18T07:59:59Z';f.input.capabilities.observed_at=f.input.calendar.observed_at=new Date(now).toISOString();assert.equal(assess(f.input,now).status,'HOLD');});

test('impossible observation dates and normalized 24:00 time fail closed',()=>{
  for(const [invalid,valid] of [['2026-02-30T08:05:00Z','2026-03-02T08:05:00Z'],['2026-12-17T24:00:00-08:00','2026-12-18T08:00:00Z']]){
    const f=fixture();const now=Date.parse(valid);const d=new Date(now);const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);const v=Object.fromEntries(parts.map(x=>[x.type,x.value]));const today=v.year+'-'+v.month+'-'+v.day;
    f.input.binding.observed_at=invalid;f.input.capabilities.observed_at=f.input.calendar.observed_at=valid;f.input.calendar.pacific_date=today;f.input.binding.requiredFrom=f.input.calendar.release_from=f.input.calendar.prepared_from='2026-01-01';
    f.input.calendar.rows=Array.from({length:31},(_,i)=>{const date=new Date(today+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+i);return {...f.input.calendar.rows[i],date:date.toISOString().slice(0,10),prepared_at:'2026-01-01T00:00:00Z'}});
    assert.equal(assess(f.input,now).status,'HOLD');assert.ok(assess(f.input,now).errors.some(x=>x.startsWith('deployment:')));
  }
});
test('impossible prepared timestamp is rejected',()=>{const f=fixture();f.input.calendar.rows[0].prepared_at='2026-02-30T00:00:00Z';assert.equal(assess(f.input,f.now).firstGap.reason,'not-prepared-before-date');});
