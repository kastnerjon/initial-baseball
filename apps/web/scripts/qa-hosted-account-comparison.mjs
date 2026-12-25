import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { assertQaDay, comparisonAcknowledgement } from './qa-hosted-account-guard.mjs';
import {
  RESOLVE, active, attempt, customPath, dismissFirstDailyTutorial, gameResponse, gameplayStageReporter,
  issueGameplayFixture, next, resolved, statePath, terminalResult,
} from './qa-hosted-gameplay.mjs';

export async function awaitComparisonAlias({request,phase,run,attempt,github,binding,proveProtection}){
  assert.match(run,/^[0-9]+$/);
  assert.match(attempt,/^[0-9]+$/);
  const since=Math.floor(Date.now()/1000)*1000;
  const query='?per_page=100&since='+encodeURIComponent(new Date(since).toISOString());
  console.log('READY for verified comparison alias '+phase+'; run '+run+' attempt '+attempt);
  while(Date.now()-since<8*60*1000){
    assertQaDay(request);
    const comments=await github('/issues/477/comments'+query);
    const matches=comments.map(c=>comparisonAcknowledgement(c,request,run,attempt,since,phase)).filter(Boolean);
    assert.ok(matches.length<=1,'Multiple comparison acknowledgements');
    if(matches.length===1){
      await binding(matches[0]);
      await proveProtection();
      return matches[0];
    }
    await delay(5000);
  }
  throw Error('Verified comparison alias acknowledgement missing');
}

export function summarizeTimings(values){
  assert.ok(values.length&&values.every(value=>Number.isFinite(value)&&value>=0));
  const sorted=[...values].sort((a,b)=>a-b);
  const percentile=p=>sorted[Math.ceil(sorted.length*p)-1];
  return {n:sorted.length,p50:percentile(.5),p95:percentile(.95)};
}

async function doAtBats(page,path,first,last,total,wait,samples){
  for(let pitch=first;pitch<=last;pitch++){
    await active(page,pitch,total,wait);
    assert.equal(terminalResult(await resolved(page,path,samples)).outcome,'K');
    await next(page).click();
  }
}

function collect(samples){
  return {
    first:summarizeTimings(samples.map(([first])=>first)),
    subsequent:summarizeTimings(samples.flatMap(([, ...subsequent])=>subsequent)),
  };
}

export async function runAccountComparison({
  request,context,login,gameEmails,comparisonEmails,json,navigate,binding,wait,open,admin,setStage,switchAlias,
}){
  const stage=gameplayStageReporter(setStage), daily=request.lineupId;
  const read=(browser,owner,lineup)=>json(browser,statePath(lineup),owner);
  const creator=await context(true),issuer=await login(creator,gameEmails.creator);
  const fixtures=[];
  for(const pair of comparisonEmails)fixtures.push({pair,custom:await issueGameplayFixture({creator,issuer,open,admin})});
  const runPair=async ({pair,custom},mode)=>{
    assertQaDay(request);
    const browser=await context(true),owner=await login(browser,pair[mode]);
    const verified=await read(browser,owner,daily);
    assert.equal(verified.accountId,owner);
    assert.equal(verified.primaryContinuityEnabled,mode==='candidate'?true:undefined);
    assert.equal(verified.result,null);
    const dailyPage=await browser.newPage(),dailyTimings=[];
    await navigate(dailyPage,'/');
    await active(dailyPage,1,9,wait);
    await dismissFirstDailyTutorial(dailyPage);
    await doAtBats(dailyPage,RESOLVE,1,8,9,wait,dailyTimings);
    const saved=await read(browser,owner,daily);
    assert.equal(!!saved.primaryCheckpoint,mode==='candidate');
    assert.equal(saved.result,null);

    const customPage=await browser.newPage(),boot=gameResponse(customPage,attempt(custom,'bootstrap'));
    await navigate(customPage,customPath(custom));
    assert.equal((await boot).status(),200);
    const customTimings=[];
    await doAtBats(customPage,attempt(custom,'resolve'),1,2,3,wait,customTimings);
    const {data,error}=await admin.from('custom_nine_attempt_states').select('attempt_id,status,canonical_account_attempt')
      .eq('challenge_id',custom).eq('result_account_id',owner);
    assert.ok(!error&&data.length===1,'Expected one verified Custom attempt');
    assert.equal(data[0].status,'active');
    assert.equal(data[0].canonical_account_attempt,mode==='candidate');
    const entry={browser,owner,custom,customAttempt:data[0].attempt_id,dailyPage,customPage,dailyTimings,customTimings};
    if(mode==='candidate')await browser.close();
    return entry;
  };

  stage('Comparison candidate matched Chromium actions');
  await binding();
  const candidate=[];
  for(const fixture of fixtures)candidate.push(await runPair(fixture,'candidate'));
  await binding();

  stage('Comparison wait for baseline alias');
  await switchAlias('baseline');
  stage('Comparison baseline matched Chromium actions and verified legacy saves');
  const baseline=[];
  for(const fixture of fixtures)baseline.push(await runPair(fixture,'baseline'));
  await binding();
  for(const [mode,attempts] of Object.entries({candidate,baseline})){
    console.log(JSON.stringify({kind:'hosted-matched-latency-ms',mode,engine:'chromium-desktop',
      daily:collect(attempts.map(a=>a.dailyTimings)),custom:collect(attempts.map(a=>a.customTimings))}));
  }

  stage('Comparison wait for paused alias');
  await switchAlias('paused');
  stage('Comparison reopen and complete verified legacy saves under admission pause');
  for(const {browser,owner,custom,customAttempt,dailyPage,customPage} of baseline){
    const verified=await read(browser,owner,daily);
    assert.equal(verified.primaryContinuityEnabled,true);
    assert.equal(verified.primaryCheckpoint,undefined);
    await navigate(dailyPage,'/');
    await doAtBats(dailyPage,RESOLVE,9,9,9,wait,[]);
    await wait(async()=>!!(await read(browser,owner,daily)).result);
    const complete=await read(browser,owner,daily);
    assert.equal(complete.result.atBats.length,9);
    assert.equal(complete.primaryCheckpoint,undefined);

    const boot=gameResponse(customPage,attempt(custom,'bootstrap'));
    await navigate(customPage,customPath(custom));
    assert.equal((await boot).status(),200);
    await doAtBats(customPage,attempt(custom,'resolve'),3,3,3,wait,[]);
    await wait(async()=>!!(await read(browser,owner,custom)).result);
    const {data,error}=await admin.from('custom_nine_attempt_states').select('attempt_id,status,canonical_account_attempt')
      .eq('challenge_id',custom).eq('result_account_id',owner);
    assert.ok(!error);
    assert.deepEqual(data,[{attempt_id:customAttempt,status:'completed',canonical_account_attempt:false}]);
    await browser.close();
  }
  await binding();
  assertQaDay(request);
  console.log('PASS matched Chromium latency and verified legacy Daily and Custom saves under pause; verify the operator-attested alias');
}
