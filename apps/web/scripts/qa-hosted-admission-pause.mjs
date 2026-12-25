// Exercise the real environment pause against synthetic accounts and the fixed
// QA alias. All browser contexts live only inside the trusted OIDC job.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { assertQaDay, pauseAcknowledgement } from './qa-hosted-account-guard.mjs';
import {
  RESOLVE, RESUME, active, attempt, customPath, dismissFirstDailyTutorial, gameResponse, gameplayStageReporter,
  give, issueGameplayFixture, next, resolved, sameAttempt, snapshot, statePath, terminalResult,
} from './qa-hosted-gameplay.mjs';

export async function awaitPausedDeployment({request,run,attempt,github,binding,proveProtection}){
  assert.match(run,/^[0-9]+$/);assert.match(attempt,/^[0-9]+$/);
  const since=Math.floor(Date.now()/1000)*1000;
  const query='?per_page=100&since='+encodeURIComponent(new Date(since).toISOString());
  console.log('READY for operator-verified paused alias; run '+run+' attempt '+attempt);
  while(Date.now()-since<12*60*1000){
    assertQaDay(request);
    const comments=await github('/issues/477/comments'+query);
    const matches=comments.map(comment=>pauseAcknowledgement(comment,request,run,attempt,since)).filter(Boolean);
    assert.ok(matches.length<=1,'Multiple pause acknowledgements');
    if(matches.length===1){
      await binding(matches[0]);await proveProtection();
      return matches[0];
    }
    await delay(5000);
  }
  throw Error('Paused alias acknowledgement missing');
}

async function expectPaused(response) {
  const result=await response;
  assert.equal(result.status(),503,'Fresh account admission was not paused');
  assert.equal((await result.json()).error,'account_admissions_paused');
}

async function giveUp(page) {
  await give(page).click();
  await page.getByRole('button',{name:'Yes, give up',exact:true}).click();
}

async function playOut(page,path,first,total,wait,last=total) {
  for(let pitch=first;pitch<=last;pitch++){
    await active(page,pitch,total,wait);
    assert.equal(terminalResult(await resolved(page,path,[])).outcome,'K');
    await next(page).click();
  }
}

export async function runAdmissionPause({
  request,context,login,gameEmails,json,navigate,binding,wait,open,admin,awaitPausedDeployment,setStage,
}) {
  const stage=gameplayStageReporter(setStage);
  const daily=request.lineupId;
  const read=(browser,owner,id)=>json(browser,statePath(id),owner);
  const startDaily=async(browser)=>{
    const page=await browser.newPage();
    await navigate(page,'/');
    await active(page,1,9,wait);
    await dismissFirstDailyTutorial(page);
    return page;
  };
  assert.equal(request.mode,'pause');
  assertQaDay(request);
  await binding();
  stage('Pause seed verified canonical Daily and Custom');
  const original=await context(true),creator=await context(true),fresh=await context();
  const owner=await login(original,gameEmails.player),issuer=await login(creator,gameEmails.creator);
  const freshOwner=await login(fresh,gameEmails.other);
  assert.equal(new Set([owner,issuer,freshOwner]).size,3);

  const dailyPage=await startDaily(original);
  const initial=await read(original,owner,daily);
  assert.equal(initial.primaryContinuityEnabled,true);
  assert.equal(initial.primaryCheckpoint,undefined);
  assert.equal(initial.result,null);
  await playOut(dailyPage,RESOLVE,1,9,wait,1);
  const dailyCheckpoint=snapshot(await read(original,owner,daily),owner,'primaryCheckpoint');
  assert.equal(dailyCheckpoint.revision,1);

  const custom=await issueGameplayFixture({creator,issuer,open,admin});
  const boot=attempt(custom,'bootstrap'),resolve=attempt(custom,'resolve');
  const customPage=await original.newPage(),opening=gameResponse(customPage,boot);
  await navigate(customPage,customPath(custom));
  assert.equal((await opening).status(),200);
  await active(customPage,1,3,wait);
  await playOut(customPage,resolve,1,3,wait,1);
  const customCheckpoint=snapshot(await read(original,owner,custom),owner,'customCheckpoint');

  stage('Pause wait for exact protected deployment');
  await binding();
  await awaitPausedDeployment();
  await binding();
  assertQaDay(request);

  stage('Pause rejects fresh verified Daily and Custom starts');
  const freshDaily=await startDaily(fresh);
  const pending=gameResponse(freshDaily,RESOLVE);
  await giveUp(freshDaily);
  await expectPaused(pending);
  const declinedDaily=await read(fresh,freshOwner,daily);
  assert.equal(declinedDaily.primaryContinuityEnabled,true);
  assert.equal(declinedDaily.primaryCheckpoint,undefined);
  assert.equal(declinedDaily.result,null);

  const freshCustom=await fresh.newPage(),deniedCustom=gameResponse(freshCustom,boot);
  await navigate(freshCustom,customPath(custom));
  await expectPaused(deniedCustom);
  const declinedCustom=await read(fresh,freshOwner,custom);
  assert.equal(declinedCustom.customCheckpoint,undefined);
  assert.equal(declinedCustom.result,null);
  await fresh.close();

  stage('Pause preserves cross-device Daily and Custom recovery and completion');
  const returning=await context(),returningOwner=await login(returning,gameEmails.player);
  assert.equal(returningOwner,owner);
  const otherDaily=await returning.newPage(),resuming=gameResponse(otherDaily,RESUME);
  await navigate(otherDaily,'/');
  const resumed=await resuming;
  assert.equal(resumed.status(),200);
  const resumedDaily=await resumed.json();
  assert.equal(resumedDaily.kind,'active');
  sameAttempt(dailyCheckpoint,resumedDaily,1);
  assert.equal(resumedDaily.completedAtBats.length,1);
  await active(otherDaily,2,9,wait);
  await dismissFirstDailyTutorial(otherDaily);

  const otherCustom=await returning.newPage(),resumingCustom=gameResponse(otherCustom,boot);
  await navigate(otherCustom,customPath(custom));
  const resumedCustom=await resumingCustom;
  assert.equal(resumedCustom.status(),200);
  assert.equal((await resumedCustom.json()).attemptProgress.completedAtBats.length,1);
  sameAttempt(customCheckpoint,snapshot(await read(returning,owner,custom),owner,'customCheckpoint'),customCheckpoint.revision);

  await playOut(otherDaily,RESOLVE,2,9,wait);
  await wait(async()=>!!(await read(returning,owner,daily)).result);
  const finishedDaily=(await read(returning,owner,daily)).result;
  assert.equal(finishedDaily.resultKey,'primary_signed:primary-signed-'+dailyCheckpoint.attemptId);
  assert.equal(finishedDaily.atBats.length,9);

  await playOut(otherCustom,resolve,2,3,wait);
  await wait(async()=>!!(await read(returning,owner,custom)).result);
  const finishedCustom=(await read(returning,owner,custom)).result;
  assert.equal(finishedCustom.atBats.length,3);
  const ledger=await admin.from('custom_nine_attempt_states').select('attempt_id,status,canonical_account_attempt')
    .eq('challenge_id',custom).eq('result_account_id',owner);
  assert.ok(!ledger.error);
  assert.deepEqual(ledger.data,[{attempt_id:customCheckpoint.attemptId,status:'completed',canonical_account_attempt:true}]);

  stage('Pause still permits guest Daily and Custom gameplay');
  const guest=await context(true),guestDaily=await startDaily(guest);
  await playOut(guestDaily,RESOLVE,1,9,wait,1);
  const guestCustom=await guest.newPage(),guestOpening=gameResponse(guestCustom,boot);
  await navigate(guestCustom,customPath(custom));
  assert.equal((await guestOpening).status(),200);
  await playOut(guestCustom,resolve,1,3,wait,1);
  for(const id of [daily,custom]){
    const visible=await read(guest,null,id);
    assert.equal(visible.accountId,null);
    assert.equal(visible.primaryCheckpoint,undefined);
    assert.equal(visible.customCheckpoint,undefined);
  }
  await binding();
  assertQaDay(request);
  console.log('PASS paused fresh Daily and Custom admission, canonical cross-device completion, and guest play');
}
