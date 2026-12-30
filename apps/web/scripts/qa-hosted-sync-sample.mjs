// One current protected build per run. The mode asserts existing behavior,
// never sets flags or trusts archived statuses. See hosted-account-candidate-qa.md.
import assert from 'node:assert/strict';
import { ORIGIN, assertQaDay } from './qa-hosted-account-guard.mjs';
import { summarizeTimings } from './qa-hosted-account-comparison.mjs';
import { RESOLVE, active, attempt, customPath, dismissFirstDailyTutorial, gameResponse,
  next, resolved, statePath, terminalResult } from './qa-hosted-gameplay.mjs';

// Retained three-player QA gameplay fixture, issued by the dedicated synthetic
// gameplay creator on Dec 25. A caller cannot supply a Custom ID or account.
const CUSTOM='custom-lineup-v2-9b2f1ecb-8df8-48dc-809e-00b8c776f07c';
const CUSTOM_RESOLVE=attempt(CUSTOM,'resolve');
const modes=['sample-off','sample-on'];

export function verifyDailySample(value,owner,enabled,after){
  assert.ok(owner && value.accountId===owner && value.result===null);
  assert.equal(value.primaryContinuityEnabled,enabled?true:undefined);
  if(enabled&&after){
    assert.equal(value.primaryCheckpoint?.kind,'active');
    assert.equal(value.primaryCheckpoint.revision,8);
  }else assert.equal(value.primaryCheckpoint,undefined);
}

export function verifyCustomSample(rows,owner,enabled){
  assert.ok(owner&&Array.isArray(rows)&&rows.length===1);
  const row=rows[0];
  assert.ok(row.challenge_id===CUSTOM&&row.result_account_id===owner&&row.result_account_bound===true
    &&row.status==='active'&&row.creator_seen===false&&row.canonical_account_attempt===enabled
    &&row.revision===2&&row.result_account_verified_revision===2);
}

// Preserve individual durations so repeated runs can be pooled by device
// and action position without averaging percentiles or logging any gameplay.
export function sampleTimings(runs,n){
  assert.ok(runs.length===2&&runs.every(r=>r.length===n&&r.every(t=>Number.isSafeInteger(t)&&t>=0)));
  const summarize=ms=>({...summarizeTimings(ms),ms});
  return {first:summarize(runs.map(r=>r[0])),later:summarize(runs.flatMap(r=>r.slice(1)))};
}

export async function measure(page,path,total,wait){
  const samples=[];
  let requests=0,success=0;
  const inspect=r=>{
    const url=new URL(r.url());
    if(url.origin===ORIGIN&&url.pathname===path&&r.method()==='POST')requests++;
  };
  const response=r=>{
    const url=new URL(r.url());
    if(url.origin===ORIGIN&&url.pathname===path&&r.request().method()==='POST'&&r.status()===200)success++;
  };
  page.on('request',inspect);
  page.on('response',response);
  try{
    for(let pitch=1;pitch<total;pitch++){
      await active(page,pitch,total,wait);
      assert.equal(requests,pitch-1,'Unexpected resolve before confirmation');
      assert.equal(terminalResult(await resolved(page,path,samples)).outcome,'K');
      assert.ok(requests===pitch&&success===pitch,'Expected one confirmed resolve per action');
      await next(page).click();
    }
    await active(page,total,total,wait);
    assert.equal(requests,total-1,'Unexpected resolution request count');
    assert.equal(success,requests,'Unconfirmed resolution request');
    return samples;
  }finally{
    page.off('request',inspect);
    page.off('response',response);
  }
}

export async function runSyncSample({request,context,login,sampleEmails,json,navigate,binding,wait,admin,setStage}){
  assert.ok(modes.includes(request.mode));
  assertQaDay(request);
  await binding();
  assert.ok(sampleEmails.length===4&&new Set(sampleEmails).size===4);
  const owners=new Set();
  const enabled=request.mode==='sample-on';
  const daily=request.lineupId;
  const byDevice={desktop:{daily:[],custom:[]},mobile:{daily:[],custom:[]}};
  setStage('Confirm fixed synthetic QA fixture');
  const check=await admin.from('custom_nine_issued_challenges').select('puzzle_id')
    .eq('puzzle_id',CUSTOM).eq('schema_version',2).eq('ruleset_version','points-v4')
    .eq('display_title','QA gameplay my2hddj1').single();
  assert.ok(!check.error&&check.data?.puzzle_id===CUSTOM);
  const start=new Date().toISOString();
  // Alternate which viewport goes first in the second pair.
  for(const [i,desktop] of [true,false,false,true].entries()){
    const device=desktop?'desktop':'mobile';
    const series=byDevice[device];
    assertQaDay(request);
    setStage('Sync sample verified login '+device);
    const c=await context(desktop);
    try {
      const owner=await login(c,sampleEmails[i]);
      assert.ok(owner&&!owners.has(owner));owners.add(owner);
      const page=await c.newPage();
      setStage('Sync sample exact Daily opening '+device);
      const opening=page.waitForResponse(r=>new URL(r.url()).origin===ORIGIN
        &&new URL(r.url()).pathname==='/api/account/game-context'
        &&new URL(r.url()).searchParams.get('lineupId')===daily,{timeout:25000});
      const [response]=await Promise.all([opening,navigate(page,'/')]);
      assert.equal(response.status(),200);
      verifyDailySample(await response.json(),owner,enabled,false);
      await active(page,1,9,wait);
      await dismissFirstDailyTutorial(page);
      setStage('Sync sample Daily confirmed actions '+device);
      series.daily.push(await measure(page,RESOLVE,9,wait));
      verifyDailySample(await json(c,statePath(daily),owner),owner,enabled,true);
      setStage('Sync sample Custom opening '+device);
      const [opened]=await Promise.all([gameResponse(page,attempt(CUSTOM,'bootstrap')),navigate(page,customPath(CUSTOM))]);
      assert.equal(opened.status(),200);
      const boot=await opened.json();
      assert.ok(boot.attemptMode==='reserved'&&boot.atBats.length===3
        &&boot.attemptProgress.completedAtBats.length===0&&boot.attemptProgress.strikeCount===0);
      setStage('Sync sample Custom confirmed actions '+device);
      series.custom.push(await measure(page,CUSTOM_RESOLVE,3,wait));
      const saved=await admin.from('custom_nine_attempt_states')
        .select('challenge_id,result_account_id,result_account_bound,status,creator_seen,canonical_account_attempt,revision,result_account_verified_revision')
        .eq('challenge_id',CUSTOM).eq('result_account_id',owner).limit(2);
      assert.ok(!saved.error);
      verifyCustomSample(saved.data,owner,enabled);
    }finally{await c.close();}
  }
  const end=new Date().toISOString();
  await binding();assertQaDay(request);
  const results=Object.entries(byDevice).map(([device,s])=>({
    device,daily:sampleTimings(s.daily,8),custom:sampleTimings(s.custom,2),
  }));
  console.log(JSON.stringify({kind:'qa-sync-confirmed-ms',mode:request.mode,engine:'chromium',
    start,end,results}));
}
