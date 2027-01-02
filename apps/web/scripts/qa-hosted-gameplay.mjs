// Only imported by the reviewed trusted-main, origin-guarded OIDC runner.
// Never load candidate source into this process, accept arbitrary URLs, or log
// browser cookies, auth material, response bodies, answers, tokens, or player IDs.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { abortBeforeAdmission, dropCustomTerminalResponse } from './qa-hosted-gameplay-interruption.mjs';
import { ORIGIN, assertQaDay } from './qa-hosted-account-guard.mjs';

export async function runReadiness({request,browser,headers,binding}){
  assert.equal(request.mode,'readiness');assertQaDay(request);await binding();
  const path='/archive/original/'+request.date+'/'+request.lineupId;
  const response=await fetch(ORIGIN+path,{headers:await headers(),redirect:'manual',signal:AbortSignal.timeout(20000)});
  assert.equal(response.status,200,'Exact protected replay unavailable');
  assert.ok(/^text\/html(?:;|$)/i.test(response.headers.get('content-type')??''));
  // Parse the actual document, never match strings in scripts or hydrate it.
  const c=await browser.newContext({javaScriptEnabled:false,serviceWorkers:'block'});
  try {
    await c.route('**/*',r=>r.abort());
    const page=await c.newPage();await page.setContent(await response.text(),{waitUntil:'domcontentloaded',timeout:20000});
    const main=page.locator('main');assert.equal(await main.count(),1);
    const expected={'data-featured-admission':'original-primary','data-featured-puzzle-id':request.lineupId,
      'data-featured-puzzle-date':request.date,'data-featured-play-mode':'original'};
    for(const [key,value] of Object.entries(expected)) assert.equal(await main.getAttribute(key),value,'Exact admission marker mismatch');
    await binding();assertQaDay(request);
    console.log(JSON.stringify({kind:'qa-readiness-replay',sha:request.sha,deployment:request.deployment,
      observed_at:new Date().toISOString(),status:200,...expected}));
  } finally {await c.close();}
}

export const RESOLVE='/api/daily/resolve', RESUME='/api/daily/account-resume';
export const statePath=id=>'/api/account/game-context?lineupId='+encodeURIComponent(id);
const libraryPath='/api/account/results/discover';

// Each run uses new synthetic accounts. Check the entire set before navigating
// on the second device. Do not print account data, titles or response bodies.
export function verifyProgressList(value,owner,expected=null){
  assert.ok(value?.accountId===owner&&Array.isArray(value.active),'Verified progress unavailable');
  assert.ok(value.active.length===(expected?1:0),'Unexpected progress count');
  if(!expected)return;
  const row=value.active[0];
  assert.ok(row&&Object.keys(row).sort().join(',')==='at,date,id,state,title,total','Unexpected progress fields');
  assert.ok(row.id===expected.id&&row.state==='active'&&row.date===expected.date&&row.at===expected.at
    &&row.total===expected.total&&typeof row.title==='string'&&row.title.length>0,'Wrong saved game');
}
// One synthetic start. Check the controls separately from the title, which
// can contain arbitrary text. Never include private text or URLs in errors.
const shelf='.games-shelf > section:first-child';
export async function visibleResume(page,expected,total,{discover=false,date=null}={}){
  const row=page.locator(discover?'a.lineup-row':shelf+' li');
  await row.waitFor({state:'visible',timeout:25000});
  const link=discover?row:row.locator('a');
  const action=row.locator(discover?'.lineup-action':'b');
  const detail=row.locator(discover?'.lineup-copy > span:last-child':'.games-info small:last-of-type');
  assert.ok(await link.getAttribute('href')===expected,'Wrong resume destination');
  assert.ok(await action.isVisible()&&/^Resume\s*›?$/.test((await action.innerText()).trim()),'Missing Resume action');
  let progress='At bat 2 of '+total;
  const stamp=detail.locator('time');
  if(date&&!discover){
    const day=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(date));
    assert.ok(await stamp.count()===1&&await stamp.isVisible()&&await stamp.getAttribute('datetime')===date
      &&(await stamp.innerText()).trim()===day+' ·','Wrong resume date');
    progress=day+' · '+progress;
  }else assert.ok(await stamp.count()===0,'Unexpected resume date');
  assert.ok(await detail.isVisible()&&(await detail.innerText()).trim()===progress,'Wrong at-bat display');
  if(!discover){
    const section=page.locator(shelf);
    assert.ok(!/saved to account|on this device/i.test(await section.innerText()),'Unexpected storage label');
    assert.ok(await row.locator('.games-progress').isVisible(),'Hidden progress bar');
    assert.ok(await row.locator('.games-progress > span').count()===total
      &&await row.locator('.games-progress > span:visible').count()===total
      &&await row.locator('.games-progress > [data-complete=true]').count()===1,'Wrong progress bar');
  }
  return link;
}

export async function checkCompletedLinks(page,rows,custom,replay,points){
  for(const href of [custom,replay]){
    const row=rows.filter({has:page.locator('a[href="'+href+'"]')});
    const link=row.locator('a');
    assert.ok(await row.count()===1&&await link.count()===1,'Wrong completed links');
    await row.locator('details > summary').click({timeout:10000});
    await link.click({trial:href===custom,timeout:10000});
  }
  await page.waitForURL(ORIGIN+replay,{timeout:25000});
  const score=page.getByRole('region',{name:'Summary',exact:true}).locator('.completed-comparison-score');
  await score.waitFor({state:'visible',timeout:25000});
  assert.ok((await score.innerText()).trim()===String(points),'Wrong Daily scorecard');
}

export const customPath=id=>'/custom/'+id;
export const attempt=(id,action)=>'/api/custom-lineup/challenges/'+id+'/attempt/'+action;
export const gameResponse=(page,path)=>page.waitForResponse(r=>new URL(r.url()).origin===ORIGIN
  && new URL(r.url()).pathname===path && r.request().method()==='POST',{timeout:25000});
export const give=page=>page.getByRole('button',{name:'Give up',exact:true});
// Only fixed stage labels and allowlisted numeric/status facts may be logged.
// Do not log Playwright error text, request/response payloads, DOM text, or cookies.
export function gameplayStageReporter(setStage,log=console.log){
  return label=>{setStage(label);log('HOSTED gameplay step: '+label);};
}

// A fresh guest visits the public mobile landing. Observe the page's own GET.
// A flag-off rollback must independently prove the old landing and API denial.
export async function checkDiscoverLanding({context,navigate,json}){
  const guest=await context();
  const path='/api/community?view=ranked';
  try{
    const page=await guest.newPage();
    const reads=[];
    page.on('response',r=>{
      if(r.url()===ORIGIN+path&&r.request().method()==='GET')reads.push(r);
    });
    await navigate(page,'/archive');
    const nav=page.locator('nav.discover-tabs');
    const current=nav.locator('a[aria-current=page]');
    await current.waitFor({state:'visible',timeout:15000});
    const tabs=await nav.locator('a:visible').allTextContents();
    if(await current.getAttribute('href')==='/archive'){
      assert.ok(tabs.join('|')==='All|Official|Community'&&await nav.locator('a').count()===3,'Wrong rollback tabs');
      const denied=await json(guest,path,null,404);
      assert.ok(denied?.error==='unavailable'&&Object.keys(denied).length===1&&!reads.length,'Expected ranked denial');
      return 'ranked disabled';
    }
    assert.ok(await current.getAttribute('href')==='/archive?tab=hot'
      &&tabs.join('|')==='Hot|Official|Community|All','Missing default Hot tab');
    const heading=page.locator('.discover-list-heading h2');
    await heading.waitFor({state:'visible',timeout:15000});
    const response=reads.at(-1);
    assert.ok(reads.length>=1&&reads.length<=2&&reads.every(r=>r.status()===200
      &&/(?:^|,)\s*no-store\s*(?:,|$)/i.test(r.headers()['cache-control'])),'Expected uncached ranked reads');
    // The client discards an in-flight feed at the hour and an in-flight
    // Hot feed when the previous snapshot expires at five past. Compare
    // browser request starts, not response arrivals (both can arrive late).
    if(reads.length===2){
      const start=reads[0].request().timing().startTime,end=response.request().timing().startTime;
      const hour=3600000,grace=300000;
      const rollover=Math.floor(start/hour)!==Math.floor(end/hour);
      const expires=start%hour<grace&&end%hour>=grace&&(await reads[0].json()).kind==='hot';
      assert.ok(start>0&&end>start&&end-start<=15000&&(rollover||expires),'Unexpected duplicate ranked read');
    }
    const {kind,items}=await response.json();
    const hot=kind==='hot',title=hot?'Last 24 hours':'Recent lineups';
    // Prepared QA always has an eligible current primary, even with no activity.
    assert.ok((hot||kind==='recent')&&Array.isArray(items)&&items.length>=(hot?2:1)&&items.length<=545,
      'Invalid ranked feed');
    const updated=page.locator('.discover-list-heading small');
    assert.ok((await heading.innerText()).trim()===title&&await updated.count()===(hot?1:0)
      &&(!hot||(await updated.isVisible()&&(await updated.innerText()).trim()==='Updated hourly')),'Wrong discovery freshness');
    const list=page.getByRole('list',{name:title,exact:true});
    const rows=await list.locator('> li > .lineup-row:visible').evaluateAll(nodes=>nodes.map(node=>({
      href:(node.matches('a')?node:node.querySelector('.lineup-primary'))?.getAttribute('href'),
      badge:node.querySelector('.lineup-badge')?.innerText.trim()
    })));
    assert.ok(rows.length===Math.min(items.length,30),'Wrong first page length');
    for(const [index,item] of items.entries()){
      assert.ok(hot?item.rank===index+1&&Number.isSafeInteger(item.plays)&&item.plays>0
        &&(!index||items[index-1].plays>=item.plays):item.rank===null&&item.plays===null,'Wrong ranked activity');
      if(index>=rows.length)continue;
      const href='creator' in item?'/custom/'+encodeURIComponent(item.puzzleId):item.href;
      assert.ok(rows[index].href===href&&rows[index].badge===(hot?'#'+item.rank:String(item.atBats??9)),
        'Wrong ranked link or badge');
    }
    return hot?'Hot ranking':'Recent fallback';
  }finally{await guest.close();}
}
export const next=page=>page.locator('.button-next-at-bat');
// A fresh browser shows the native modal tutorial on first Daily entry.
// Dismiss through the actual player-facing control; no forced click,
// injected storage, disabled dialog, or removal of a real UI obstruction.
export async function dismissFirstDailyTutorial(page){
  const dialog=page.locator('dialog.daily-how-to-dialog[open]');
  await dialog.waitFor({state:'visible',timeout:15000});
  await dialog.getByRole('button',{name:'Got it',exact:true}).click({timeout:12000});
  await dialog.waitFor({state:'hidden',timeout:12000});
}
export const active=async(page,pitch,total,wait)=>{
  await wait(async()=>await give(page).isVisible() && await give(page).isEnabled());
  const refined=page.getByRole('button',{name:new RegExp('^Scorecard, '+(pitch-1)+' of '+total+' completed, At bat '+pitch+' of '+total+',')});
  const legacy=page.locator('[aria-label="At-bat '+pitch+': current"]');
  await wait(async()=>await refined.isVisible()||await legacy.isVisible());
};
export function snapshot(value,account,key){
  assert.equal(value.accountId,account);assert.equal(value.result,null);
  const checkpoint=value[key];assert.ok(checkpoint&&typeof checkpoint.attemptId==='string'&&Number.isSafeInteger(checkpoint.revision));
  if(key==='primaryCheckpoint')assert.equal(checkpoint.kind,'active');
  return checkpoint;
}
export function sameAttempt(a,b,revision){
  assert.equal(b.attemptId,a.attemptId);assert.equal(b.revision,revision);
}
// Drive the actual stale button and verify the application's automatic
// recovery, not a direct API request or a test-initiated reload.
async function rejectStale(page,path,recoveryPath,expectedErrors){
  const pending=gameResponse(page,path),recovered=gameResponse(page,recoveryPath);
  await give(page).click();
  await page.getByRole('button',{name:'Yes, give up',exact:true}).click();
  const response=await pending;
  assert.equal(response.status(),409,'Stale browser action was not rejected');
  assert.ok(expectedErrors.includes((await response.json()).error),'Wrong conflict response');
  const fresh=await recovered;
  assert.equal(fresh.status(),200,'Automatic recovery failed');
  return fresh.json();
}
export async function resolved(page,path,samples,guess=false){
  if(!guess) await give(page).click();
  const confirm=async()=>page.getByRole('button',{name:guess?'Submit Guess':'Yes, give up',exact:true}).click();
  const start=performance.now();
  // Register the wait first and handle both failures, even on a late page close.
  const [response]=await Promise.all([gameResponse(page,path),confirm()]);
  assert.equal(response.status(),200,'Game action failed');
  const result=await response.json();await next(page).waitFor({timeout:25000});
  samples.push(Math.round(performance.now()-start));return result;
}
export function terminalResult(raw){
  assert.ok(raw?.result && raw.result.kind!=='incorrect','Expected terminal at-bat');
  return raw.result;
}
function percentile(samples,p){
  const sorted=[...samples].sort((a,b)=>a-b);return sorted[Math.ceil(sorted.length*p)-1];
}
async function localHint(page,path,stage,mode){
  const requests=[];
  const listen=r=>{if(r.method()==='POST'&&new URL(r.url()).pathname.startsWith(path))requests.push(1);};
  page.on('request',listen);
  try{
    const hint=page.locator('.button-hint');
    const before=await page.locator('.hint-value,.hint-stat-grid:not(.hint-stat-placeholders)').count();
    stage(mode+' local hint button');
    await hint.click({timeout:12000});
    stage(mode+' local hint rendering');
    await page.waitForFunction(n=>document.querySelectorAll('.hint-value,.hint-stat-grid:not(.hint-stat-placeholders)').length>n,before,{timeout:12000});
    // Drain the browser's actual event turn. No server call is needed for reveal.
    stage(mode+' local hint network isolation');
    await page.waitForTimeout(150);assert.equal(requests.length,0,'Hint tap made gameplay HTTP request');
  }finally{page.off('request',listen);}
}

export async function issueGameplayFixture({creator,issuer,open,admin}){
  const cp=await creator.newPage();await open(cp);
  const title='QA gameplay '+Date.now().toString(36);
  await cp.getByLabel('Lineup name',{exact:true}).fill(title);
  await cp.getByLabel('Number of players').selectOption('3');
  for(const name of ['Derek Jeter','Albert Pujols','Ichiro Suzuki']){
    await cp.getByRole('searchbox',{name:'Find a player'}).fill(name);
    await cp.getByRole('list',{name:'Matching players'}).getByText(name,{exact:true}).click({timeout:20000});
  }
  await cp.getByText('Draft saved to your account',{exact:true}).waitFor({timeout:25000});
  const issue=gameResponse(cp,'/api/custom-lineup/create');
  await cp.getByRole('button',{name:'Save & share'}).click();
  const issued=await issue;assert.equal(issued.status(),201);
  const id=(await issued.json()).puzzleId;
  assert.match(id,/^custom-lineup-v2-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  // The service-side fixture owner must be the separately verified creator.
  const issuedRow=await admin.from('custom_nine_issued_challenges').select('creator_account_id,display_title').eq('puzzle_id',id).single();
  assert.ok(!issuedRow.error&&issuedRow.data.creator_account_id===issuer&&issuedRow.data.display_title===title);
  await cp.close();
  return id;
}

// Reuse the first successful context poll only within this device and assertion.
export async function waitForCompletedContext(wait,readContext){
  let context;
  await wait(async()=>{
    context=await readContext();
    return Boolean(context.result);
  });
  assert.ok(context.result,'Missing hosted completion');
  return context;
}

export async function runGameplay({request,context,login,gameEmails,json,navigate,headers,binding,wait,open,admin,setStage}){
  assert.ok(['gameplay','gameplay-webkit','gameplay-resilience'].includes(request.mode));assertQaDay(request);await binding();
  const stage=gameplayStageReporter(setStage);
  const resilience=request.mode==='gameplay-resilience';
  stage('Guest Discover landing and ranking availability');
  const discover=await checkDiscoverLanding({context,navigate,json});
  console.log(JSON.stringify({kind:'qa-discover-landing',result:discover==='ranked disabled'?'SKIP':'PASS',view:discover}));
  const daily=request.lineupId,samples={daily:[],custom:[]};
  const a=await context(true),b=await context(),foreign=await context(),creator=await context(true);
  const owner=await login(a,gameEmails.player),mobileOwner=await login(b,gameEmails.player);
  assert.equal(owner,mobileOwner);
  const other=await login(foreign,gameEmails.other),issuer=await login(creator,gameEmails.creator);
  assert.equal(new Set([owner,other,issuer]).size,3);
  const read=(c,id,lineup)=>json(c,statePath(lineup),id);
  const progress=async(c,id,expected)=>verifyProgressList(await json(c,libraryPath,id),id,expected);
  const p=await a.newPage();
  stage('Daily first device navigation and exact account context');
  // Capture actual identity, not just a requested lineup that might not be open.
  const opening=p.waitForResponse(r=>new URL(r.url()).origin===ORIGIN&&new URL(r.url()).pathname==='/api/account/game-context'&&
    new URL(r.url()).searchParams.get('lineupId')===daily,{timeout:25000});
  await navigate(p,'/');const openingResponse=await opening;
  console.log('HOSTED Daily initial exact account-context HTTP '+openingResponse.status());
  assert.equal(openingResponse.status(),200);
  const opened=await openingResponse.json();
  stage('Daily verified owner and enabled continuity');
  assert.equal(opened.accountId,owner);assert.equal(opened.primaryContinuityEnabled,true);
  assert.equal(opened.result,null);assert.equal(opened.primaryCheckpoint,undefined);
  stage('Daily first device active scorecard and controls');
  await active(p,1,9,wait);
  stage('Daily first desktop tutorial dismissal');
  await dismissFirstDailyTutorial(p);
  await localHint(p,'/api/daily/',stage,'Daily');
  stage('Local hint alone leaves the other browser empty');
  await progress(b,owner);
  if(resilience){
    stage('Daily precommit network interruption and reopen');
    await abortBeforeAdmission(p,wait);
    const uncommitted=await read(a,owner,daily);
    assert.equal(uncommitted.result,null);
    assert.equal(uncommitted.primaryCheckpoint,undefined);
    await p.reload({waitUntil:'domcontentloaded'});
    await active(p,1,9,wait);
  }
  stage('Daily first confirmed give up and reveal');
  assert.equal(terminalResult(await resolved(p,RESOLVE,samples.daily)).outcome,'K');
  stage('Daily first next batter');
  await next(p).click();await active(p,2,9,wait);
  stage('Daily first authoritative checkpoint');
  const first=snapshot(await read(a,owner,daily),owner,'primaryCheckpoint');assert.equal(first.revision,1);
  stage('Daily account progress before second device navigation');
  await progress(b,owner,{id:daily,date:request.date,at:2,total:9});
  await progress(foreign,other);

  const q=await b.newPage();
  const dated='/daily/main/'+request.date;
  stage('Daily visible in fresh mobile My Games');
  await navigate(q,'/results');
  await visibleResume(q,dated,9,{date:request.date});
  stage('Daily filtered Discover Resume opens the exact checkpoint');
  await navigate(q,'/archive?tab=official&status=active');
  const link=await visibleResume(q,dated,9,{discover:true});
  const [resumedDaily]=await Promise.all([gameResponse(q,RESUME),link.click({timeout:15000})]);
  const second=await resumedDaily.json();
  assert.equal(second.kind,'active');sameAttempt(first,second,1);
  assert.equal(second.completedAtBats.length,1);assert.equal(second.completedAtBats[0].outcome,'K');
  await active(q,2,9,wait);
  stage('Daily first mobile tutorial dismissal');
  await dismissFirstDailyTutorial(q);
  // Device A commits while B holds its old authorized token. The server must
  // reject B's stale action without allowing a second resolution.
  assert.equal(terminalResult(await resolved(p,RESOLVE,samples.daily)).outcome,'K');
  await next(p).click();await active(p,3,9,wait);
  stage('Daily stale mobile action and recovery');
  const latest=await rejectStale(q,RESOLVE,RESUME,['game_conflict']);
  sameAttempt(first,latest,2);assert.equal(latest.completedAtBats.length,2);
  await active(q,3,9,wait);assert.equal(await next(q).isVisible(),false);
  sameAttempt(first,snapshot(await read(b,owner,daily),owner,'primaryCheckpoint'),2);
  const mismatch=await json(foreign,RESUME,owner,409,{method:'POST',data:{lineupId:daily}});
  assert.equal(mismatch.error,'account_changed');
  const unrelated=await read(foreign,other,daily);
  assert.equal(unrelated.result,null);assert.equal(unrelated.primaryCheckpoint,undefined);
  // The recovered mobile UI continues without a manual reload.
  for(let pitch=3;pitch<9;pitch++){
    assert.equal(terminalResult(await resolved(q,RESOLVE,samples.daily)).outcome,'K');
    await next(q).click();await active(q,pitch+1,9,wait);
  }

  stage('Daily final action lost acknowledgement and fresh-device receipt');
  let committed=false;
  await q.route(ORIGIN+RESOLVE,async route=>{
    try{
      const response=await route.fetch({headers:await headers(route.request().headers()),maxRedirects:0,timeout:20000});
      try{if(response.status()===200){const data=await response.json();committed=data.result?.kind!=='incorrect'&&data.hintBundle===null;}}finally{await response.dispose();}
    }catch{/* only stage-level failure is emitted */}
    await route.abort().catch(()=>{});
  },{times:1});
  await give(q).click();await q.getByRole('button',{name:'Yes, give up',exact:true}).click();
  await wait(()=>committed);await q.close();
  // The old desktop context has the same verified account, but no terminal
  // proof or final response. Opening triggers the existing server receipt recovery.
  await p.reload({waitUntil:'domcontentloaded'});
  const {result:completed}=await waitForCompletedContext(wait,()=>read(a,owner,daily));
  assert.equal(completed.lineupId,daily);assert.equal(completed.points,0);
  assert.equal(completed.atBats.length,9);assert.ok(completed.atBats.every(x=>x.outcome==='K'));
  assert.equal(completed.populationAdmitted,true);
  const sid=completed.resultKey.replace(/^primary_signed:/,'');
  assert.equal(sid,'primary-signed-'+first.attemptId);
  const resultCount=await admin.from('daily_completed_results').select('submission_id',{count:'exact',head:true}).eq('submission_id',sid);
  const atBatCount=await admin.from('daily_at_bat_results').select('attempt_id',{count:'exact',head:true}).eq('attempt_id',sid);
  assert.ok(!resultCount.error&&!atBatCount.error);assert.equal(resultCount.count,1);assert.equal(atBatCount.count,9);
  const mobileDone=await b.newPage();await navigate(mobileDone,'/');
  assert.deepEqual((await waitForCompletedContext(wait,()=>read(b,owner,daily))).result,completed);
  await p.locator('.game-shell-completed-refined,.complete-card').first().waitFor({timeout:25000});
  await mobileDone.locator('.game-shell-completed-refined,.complete-card').first().waitFor({timeout:25000});
  await mobileDone.close();await p.close();
  console.log('PASS Daily desktop/mobile confirmed progress, stale fence, foreign owner, local hint, lost terminal ACK, exact population');

  stage('Issue isolated three-player Custom fixture');
  await binding();assertQaDay(request);
  const id=await issueGameplayFixture({creator,issuer,open,admin});
  const path=customPath(id),boot=attempt(id,'bootstrap'),resolve=attempt(id,'resolve');
  const x=await a.newPage(),openingCustom=gameResponse(x,boot);
  await navigate(x,path);const start=await (await openingCustom).json();
  assert.equal(start.attemptMode,'reserved');assert.equal(start.attemptProgress.completedAtBats.length,0);
  stage('Custom first active scorecard and controls');
  await active(x,1,3,wait);await localHint(x,attempt(id,''),stage,'Custom');
  stage('Completed Daily and Custom opening excluded from active games');
  await progress(b,owner);
  stage('Custom first confirmed correct guess');
  // Correct actual search selection from the issued synthetic lineup.
  await x.getByLabel('Guess the player',{exact:true}).fill('Derek Jeter');
  await x.getByRole('list',{name:'Matching players'}).getByText('Derek Jeter',{exact:true}).click({timeout:20000});
  assert.equal(terminalResult(await resolved(x,resolve,samples.custom,true)).kind,'correct');
  await next(x).click();await active(x,2,3,wait);
  const customFirst=snapshot(await read(a,owner,id),owner,'customCheckpoint');
  stage('Custom account progress before second device navigation');
  await progress(b,owner,{id,date:null,at:2,total:3});
  await progress(foreign,other);
  await progress(creator,issuer);
  stage('Mobile My Games shows only the unfinished Custom and resumes it');
  const y=await b.newPage();
  await navigate(y,'/results');
  const customLink=await visibleResume(y,path,3);
  const [openedCustom]=await Promise.all([gameResponse(y,boot),customLink.click({timeout:15000})]);
  const resumed=await openedCustom.json();
  assert.equal(resumed.attemptMode,'reserved');assert.equal(resumed.attemptProgress.completedAtBats.length,1);
  assert.equal(resumed.attemptProgress.completedAtBats[0].resolution,'correct');
  sameAttempt(customFirst,snapshot(await read(b,owner,id),owner,'customCheckpoint'),customFirst.revision);
  await active(y,2,3,wait);
  stage('Custom stale device, foreign owner, creator and guest');
  assert.equal(terminalResult(await resolved(x,resolve,samples.custom)).outcome,'K');
  await next(x).click();await active(x,3,3,wait);
  const recoveredCustom=await rejectStale(y,resolve,boot,['conflict','game_conflict']);
  assert.equal(recoveredCustom.attemptMode,'reserved');
  assert.equal(recoveredCustom.attemptProgress.completedAtBats.length,2);
  await active(y,3,3,wait);assert.equal(await next(y).isVisible(),false);
  sameAttempt(customFirst,snapshot(await read(b,owner,id),owner,'customCheckpoint'),customFirst.revision+1);
  const foreignResult=await read(foreign,other,id);assert.equal(foreignResult.result,null);assert.equal(foreignResult.customCheckpoint,undefined);
  const creatorBoot=await json(creator,boot,issuer,200,{method:'POST',localHints:true});
  assert.equal(creatorBoot.attemptMode,'creator_preview');
  const guest=await context();const guestBoot=await json(guest,boot,'guest',200,{method:'POST',localHints:true});
  assert.equal(guestBoot.attemptMode,'reserved');
  const guestResult=await read(guest,null,id);assert.equal(guestResult.accountId,null);assert.equal(guestResult.customCheckpoint,undefined);
  await active(y,3,3,wait);
  if(resilience){
    stage('Custom terminal acknowledgement loss and stale-browser receipt recovery');
    await dropCustomTerminalResponse(y,resolve,headers,wait);
    await y.close();
    await x.reload({waitUntil:'domcontentloaded'});
  }else{
    assert.equal(terminalResult(await resolved(y,resolve,samples.custom)).outcome,'K');
    await next(y).click();
  }
  const {result:customResult}=await waitForCompletedContext(wait,()=>read(b,owner,id));
  assert.equal(customResult.atBats.length,3);assert.equal(customResult.points,3);
  await x.reload({waitUntil:'domcontentloaded'});
  assert.deepEqual((await waitForCompletedContext(wait,()=>read(a,owner,id))).result,customResult);
  await x.getByRole('region',{name:'Summary',exact:true}).waitFor({timeout:25000});
  const otherCompleted=resilience?await b.newPage():y;
  if(resilience)await navigate(otherCompleted,path);
  await otherCompleted.getByRole('region',{name:'Summary',exact:true}).waitFor({timeout:25000});
  const ledger=await admin.from('custom_nine_attempt_states').select('attempt_id,status,revision,creator_seen,canonical_account_attempt')
    .eq('challenge_id',id).eq('result_account_id',owner);
  assert.ok(!ledger.error);assert.equal(ledger.data.length,1);
  assert.equal(ledger.data[0].attempt_id,customFirst.attemptId);assert.equal(ledger.data[0].status,'completed');
  assert.equal(ledger.data[0].creator_seen,false);assert.equal(ledger.data[0].canonical_account_attempt,true);
  stage('Verified completions leave no active entries');
  await progress(a,owner);
  stage('Desktop My Games shows both completions without a stale Resume');
  await navigate(x,'/results');
  const completedRows=x.locator('ul.games-completed[aria-label="Your account results"] > li');
  await completedRows.nth(1).waitFor({state:'visible',timeout:25000});
  assert.ok(await completedRows.count()===2,'Wrong number of completed games');
  const replay='/archive/original/'+request.date+'/'+daily;
  const section=x.locator(shelf);
  assert.ok(await section.isVisible()&&await section.locator('li, [role=status]').count()===0,
    'Incomplete or stale progress after completion');
  stage('Expand both results and reopen the finished Daily scorecard');
  await checkCompletedLinks(x,completedRows,path,replay,completed.points);
  console.log('PASS visible My Games and Discover Resume, desktop terminal history');
  console.log('PASS owner-only Daily and Custom progress before navigation, empty openings and completion precedence');
  console.log('PASS Custom same-account resume, correct guess, stale fence, creator and guest isolation, shared completion');
  if(!resilience)for(const [mode,values] of Object.entries(samples)){
    assert.ok(values.length>=3);console.log(JSON.stringify({kind:'hosted-action-latency-ms',mode,count:values.length,
      p50:percentile(values,.5),p95:percentile(values,.95),scope:'OIDC-proxied browser click to rendered reveal'}));
  }
  if(resilience)console.log('PASS Daily precommit interruption and Custom terminal ACK recovery');
  // Retain only these run-scoped isolated synthetic users and immutable results.
  // Do not delete/rewrite any history, share links, or mutate production.
  await binding();assertQaDay(request);
}
