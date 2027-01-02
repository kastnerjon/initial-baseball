// Trusted-main runner. Never execute candidate checkout or pass the QA admin key to a browser.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { runRetirement } from './qa-hosted-retirement.mjs';
import { runSyncSample } from './qa-hosted-sync-sample.mjs';
import { admitTodayPair, publicationFields } from './qa-hosted-today-pair.mjs';
import { runTodayJourney } from './qa-hosted-today-journey.mjs';
import { runReadiness, runGameplay } from './qa-hosted-gameplay.mjs';
import { awaitPausedDeployment, runAdmissionPause } from './qa-hosted-admission-pause.mjs';
import { awaitComparisonAlias, runAccountComparison } from './qa-hosted-account-comparison.mjs';
import { createClient } from '@supabase/supabase-js';
import { setTimeout as delay } from 'node:timers/promises';
import { REPO, BRANCH, ORIGIN, QA_DB, AUDIENCE, parseRequest, sameOrigin, assertIdentity, assertCandidate, assertProtection, assertQaRole, assertQaDay, isComparisonFixture, COMPARISON_SHA } from './qa-hosted-account-guard.mjs';

const request=parseRequest(process.env.QA_REQUEST);
if(request.mode==='comparison')assert.ok(request.sha===COMPARISON_SHA&&!isComparisonFixture(request),'Comparison starts on the current candidate');
let bindingTarget=request;
const gameplayModes=['today-pair','retirement','gameplay','gameplay-webkit','gameplay-resilience','pause','comparison'];
const sampling=request.mode==='sample-on'||request.mode==='sample-off';
const ownerEmail='qa-robot-owner-initial-baseball@example.com';
const otherEmail='qa-robot-other-initial-baseball@example.com';
const title='QA hosted draft '+Date.now().toString(36);
const gameRun=randomUUID();
const gameEmails={player:'qa-robot-game-player-'+gameRun+'@example.com',creator:'qa-robot-game-creator-'+gameRun+'@example.com',other:'qa-robot-game-other-'+gameRun+'@example.com'};
const sampleEmails=sampling?Array.from({length:4},(_,i)=>'qa-robot-game-sample-'+gameRun+'-'+i+'@example.com'):[];
const comparisonEmails=Array.from({length:3},(_,i)=>({
  candidate:'qa-robot-game-candidate-'+gameRun+'-'+i+'@example.com',
  baseline:'qa-robot-game-baseline-'+gameRun+'-'+i+'@example.com',
}));
const key='initial-baseball-custom-creator-draft-v1';
let browser,stage='preflight',cachedToken,tokenPromise;
const role=process.env.QA_SERVICE_ROLE;
if(request.mode!=='readiness') assertQaRole(role);
const admin=request.mode==='readiness'?null:createClient(QA_DB,role,{auth:{persistSession:false,autoRefreshToken:false}});
const browserEnv={PATH:process.env.PATH,HOME:process.env.HOME,LANG:'C.UTF-8'};

async function github(path){
  const r=await fetch('https://api.github.com/repos/'+REPO+path,{headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(15000)});
  assert.equal(r.status,200,'GitHub binding read failed');
  return r.json();
}
async function binding(target=bindingTarget){
  const history=isComparisonFixture(target);
  const suffix=history?'/statuses?per_page=100':'/status';
  const [branch,status]=await Promise.all([github('/branches/'+encodeURIComponent(BRANCH)),github('/commits/'+target.sha+suffix)]);
  assertCandidate(branch,history?{sha:target.sha,statuses:status}:status,target);
}
async function proveProtection(){
  const response=await fetch(ORIGIN+'/account',{redirect:'manual',signal:AbortSignal.timeout(15000)});
  assertProtection(response.status,response.headers.get('location'),response.headers.get('content-type'),
    [401,403].includes(response.status)?await response.text():'');
}
// Actual stable alias -> deployment mapping is additionally attested by the operator
// before dispatch and after completion. No reusable Vercel management token.
async function token(){
  if(cachedToken?.exp>Date.now()/1000+60)return cachedToken.value;
  if(!tokenPromise)tokenPromise=(async()=>{
    const url=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
    assert.equal(url.protocol,'https:');
    url.searchParams.set('audience',AUDIENCE);
    const r=await fetch(url,{headers:{Authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},redirect:'error',signal:AbortSignal.timeout(15000)});
    assert.equal(r.status,200,'OIDC request failed');
    const {value}=await r.json();
    const claims=JSON.parse(Buffer.from(value.split('.')[1],'base64url'));
    assertIdentity(claims);
    cachedToken={value,exp:claims.exp};return value;
  })().finally(()=>{tokenPromise=null});
  return tokenPromise;
}
async function headers(extra={}){return {...extra,'x-vercel-trusted-oidc-idp-token':await token()};}
async function forward(route){
  const url=route.request().url();
  if(!sameOrigin(url)){await route.abort();return;}
  const response=await route.fetch({headers:await headers(route.request().headers()),maxRedirects:0,timeout:20000});
  try{
    const location=response.headers().location;
    if(location&&!sameOrigin(new URL(location,url).href)){await route.abort();return;}
    await route.fulfill({response});
  }finally{await response.dispose();}
}
async function context(desktop=false){
  const c=await browser.newContext({viewport:desktop?{width:1280,height:900}:{width:390,height:844},isMobile:!desktop,hasTouch:!desktop,serviceWorkers:'block'});
  await c.route('**/*',async route=>{
    try{await forward(route);}catch{await route.abort().catch(()=>{});}
  });
  return c;
}
async function call(c,path,account,opts={}){
  const url=new URL(path,ORIGIN);assert.ok(sameOrigin(url.href));
  const {method='GET',data,form,signed=false,localHints=false}=opts;
  return c.request.fetch(url.href,{method,...(data?{data}:{}),...(form?{form}:{}),
    headers:await headers({...account&&{'x-expected-account-id':account},...method==='POST'&&{origin:ORIGIN},
      ...signed&&{'x-ib-game-protocol':'signed-v1'},...localHints&&{'x-ib-hints':'current-v1'}}),maxRedirects:0,timeout:20000});
}
async function json(c,path,account,status=200,opts={}){
  const r=await call(c,path,account,opts);try{assert.equal(r.status(),status,'Unexpected HTTP status');return await r.json();}finally{await r.dispose();}
}
async function navigate(p,path){
  const url=new URL(path,ORIGIN);assert.ok(sameOrigin(url.href));
  const r=await p.goto(url.href,{waitUntil:'domcontentloaded',timeout:25000});assert.equal(r.status(),200,'QA page unavailable');
}
async function showDrafts(page,journey){
  stage=journey+' tab selection';
  await page.getByRole('button',{name:'Drafts',exact:true}).click({timeout:25000});
  await page.getByRole('button',{name:'Drafts',exact:true,pressed:true}).waitFor({timeout:5000});
  stage=journey+' local row';
}
const field=p=>p.getByLabel('Lineup name',{exact:true});
async function wait(check){for(let i=0;i<100;i++){if(await check())return;await delay(150);}throw Error('Condition did not settle');}
async function open(p,path='/create'){await navigate(p,path);await field(p).waitFor({timeout:25000});await wait(()=>field(p).isEnabled());}
const rows=p=>p.evaluate(k=>Object.keys(localStorage).filter(x=>x.startsWith(k+':guest-v3:')).map(x=>{const v=JSON.parse(localStorage.getItem(x));return {id:v.id,title:v.payload.title};}),key);
const intent=p=>p.evaluate(k=>JSON.parse(sessionStorage.getItem(k+':guest-intent-v3')||'null')?.payload?.title,key);
const list=async(c,id)=>(await json(c,'/api/account/drafts',id)).drafts;
const draft=(c,id,d)=>json(c,'/api/account/drafts?id='+encodeURIComponent(d),id);
async function login(c,email,page){
  const allowed=sampling?sampleEmails:[ownerEmail,otherEmail,...(gameplayModes.includes(request.mode)?Object.values(gameEmails):[])];
  if(request.mode==='comparison')allowed.push(...comparisonEmails.flatMap(pair=>Object.values(pair)));
  assert.ok(allowed.includes(email),'Only dedicated synthetic accounts');
  const {data,error}=await admin.auth.admin.generateLink({type:'magiclink',email});
  assert.ok(!error && /^\d{6}$/.test(data?.properties?.email_otp??''),'Synthetic OTP generation failed');
  const otp=data.properties.email_otp;
  // Playwright only routes the first hop. Keep the POST in the shared cookie
  // context, validate its redirect without following, then route a fresh GET.
  const response=await call(c,'/api/account/auth/verify',null,{method:'POST',form:{email,token:otp}});
  try{assert.equal(response.status(),303);assert.equal(response.headers().location,ORIGIN+'/account');}finally{await response.dispose();}
  if(page){
    await navigate(page,'/account');
    await page.getByLabel('Player profile').waitFor({timeout:25000});
  }
  const session=await json(c,'/api/account/session');
  assert.ok(session.accountId===data.user.id,'App must verify the exact isolated QA identity');
  return session.accountId;
}

// Track only this run's generated guest IDs in verified synthetic owner contexts.
const fixtures=new Map();
async function cleanup(){
  for(const [draftId,{context:c,id}] of fixtures){
    try{
      if(!(await list(c,id)).some(row=>row.id===draftId))continue;
      const current=await draft(c,id,draftId);
      if(current.kind==='issued')continue;
      assert.ok(current.kind==='saved'&&current.id===draftId&&current.payload.title.startsWith(title+' '));
      await json(c,'/api/account/drafts',id,200,{method:'POST',data:{action:'discard',id:draftId,revision:current.revision}});
    }catch{
      console.error('FAIL synthetic draft cleanup');
      process.exitCode=1;
    }
  }
}

try{
  await binding();
  assertQaDay(request);
  await proveProtection();
  const {chromium,webkit}=await import(process.env.QA_PLAYWRIGHT_MODULE);
  const engine=request.mode==='gameplay-webkit'?webkit:chromium;
  browser=await engine.launch({headless:true,env:browserEnv});
  if(request.mode==='readiness') {
    stage='read-only exact original-primary admission';
    await runReadiness({request,browser,headers,binding});
  } else if(request.mode==='today-pair') {
    stage='verify exact published Today pair';
    const probe=await context();
    const feed=await json(probe,'/api/daily/today');
    await probe.close();
    const row=await admin.from('official_daily_publications').select(publicationFields)
      .eq('puzzle_date',request.date).eq('puzzle_id',request.namedId).single();
    assert.ok(!row.error,'QA edition unavailable');
    const pair=admitTodayPair(request,feed,row.data);
    await runTodayJourney({request,context,login,gameEmails,navigate,binding,wait,headers,json,pair,
      setStage:value=>{stage=value;}});
  } else if(request.mode==='community') {
    stage='community synthetic ownership';
    const c=await context(), other=await context(true), guest=await context();
    const id=await login(c,ownerEmail), foreign=await login(other,otherEmail);
    const fixture=await admin.from('custom_nine_issued_challenges').select('puzzle_id')
      .eq('creator_account_id',id).like('display_title','QA hosted draft %')
      .order('issued_at',{ascending:true}).limit(1).single();
    const puzzleId=fixture.data?.puzzle_id;
    assert.ok(!fixture.error && /^custom-lineup-v2-[a-f0-9-]{36}$/.test(puzzleId));
    const path='/api/community', data={action:'status',puzzleId};
    const status=()=>json(c,path,id,200,{method:'POST',data});
    const initial=await status();
    assert.equal(initial.state,'unlisted');
    assert.equal(initial.creator,'QA Community');
    await json(other,path,foreign,404,{method:'POST',data});
    await json(guest,path,null,401,{method:'POST',data});
    const page=await c.newPage();
    stage='community immediate publication';
    await navigate(page,'/account/creations/'+puzzleId);
    await page.getByRole('button',{name:/^(Community listing|Manage) /}).click({timeout:15000});
    try {
      await page.getByRole('button',{name:'Publish now'}).click({timeout:15000});
      await page.getByRole('button',{name:'Unlist'}).waitFor({timeout:15000});
      assert.equal((await status()).state,'public');
      stage='community public directory';
      const directory=await json(guest,path,null);
      assert.ok(directory.items.some(row=>row.puzzleId===puzzleId && row.creator===initial.creator));
      const view=await guest.newPage();
      await navigate(view,'/archive?tab=community');
      await view.getByRole('link',{name:'Community',exact:true}).waitFor({timeout:15000});
      await view.locator('ul[aria-label="Community lineups"], p[role="status"]:has-text("No community lineups yet")')
        .first().waitFor({timeout:15000});
      assert.equal(await view.locator('a[href="/custom/'+puzzleId+'"]').count(),1);
      stage='community report control';
      const row=view.getByRole('listitem').filter({has:view.locator('a[href="/custom/'+puzzleId+'"]')});
      const flag=row.getByRole('button',{name:/^Report /});
      const target=await flag.boundingBox(), icon=await flag.locator('svg').boundingBox();
      assert.ok(target?.height>=44 && target?.width>=44 && icon?.width<=16 && icon?.height<=16);
      await flag.click({timeout:5000});
      await view.getByRole('dialog',{name:'Report lineup'}).getByRole('button',{name:'Cancel'}).click({timeout:5000});
      stage='community withdrawal';
      await page.getByRole('button',{name:'Unlist'}).click();
      await page.getByRole('button',{name:'Publish now'}).waitFor({timeout:15000});
      assert.equal((await status()).state,'unlisted');
      assert.ok(!(await json(guest,path,null)).items.some(row=>row.puzzleId===puzzleId));
    } finally {
      const current=await status();
      if(current.state==='public' && current.revision===initial.revision+1)
        await json(c,path,id,200,{method:'POST',data:{action:'unlist',puzzleId,revision:current.revision}});
    }
  } else if(request.mode==='retirement') {
    await runRetirement({request,context,login,gameEmails,json,navigate,headers,binding,wait,open,admin,setStage:value=>{stage=value;}});
  } else if(sampling) {
    await runSyncSample({request,context,login,sampleEmails,json,navigate,binding,wait,admin,setStage:value=>{stage=value;}});
  } else if(request.mode==='comparison') {
    await runAccountComparison({request,context,login,gameEmails,comparisonEmails,json,navigate,binding,wait,open,admin,
      setStage:value=>{stage=value;},
      switchAlias:async phase=>{bindingTarget=await awaitComparisonAlias({request,phase,run:process.env.GITHUB_RUN_ID,
        attempt:process.env.GITHUB_RUN_ATTEMPT,github,binding,proveProtection});}});
  } else if(request.mode==='pause') {
    await runAdmissionPause({request,context,login,gameEmails,json,navigate,binding,wait,open,admin,setStage:value=>{stage=value;},
      awaitPausedDeployment:async()=>{bindingTarget=await awaitPausedDeployment({request,run:process.env.GITHUB_RUN_ID,
        attempt:process.env.GITHUB_RUN_ATTEMPT,github,binding,proveProtection});}});
  } else if(gameplayModes.includes(request.mode)) {
    stage='cross-device gameplay';
    await runGameplay({request,context,login,gameEmails,json,navigate,headers,binding,wait,open,admin,setStage:value=>{stage=value;}});
  } else {
  stage='stale guest and browser sign-in';
  const a=await context(),p=await a.newPage();await open(p);
  await field(p).fill(title+' old');await wait(async()=>await intent(p)===title+' old');
  const d=(await rows(p))[0].id;
  const stale=await a.newPage();await open(stale);
  await field(p).fill(title+' current');await wait(async()=>await intent(p)===title+' current');
  assert.equal(await intent(stale),title+' old');await p.close();
  await navigate(stale,'/account');
  let writes=0;a.on('request',r=>{if(new URL(r.url()).pathname==='/api/account/drafts'&&r.method()==='POST')writes++;});
  const id=await login(a,ownerEmail,stale);
  fixtures.set(d,{context:a,id});
  await stale.getByText('Your draft could not be synced.',{exact:false}).waitFor({timeout:25000});
  assert.equal(writes,0,'Stale implicit selection must not send a write');
  assert.ok(!(await list(a,id)).some(x=>x.id===d));
  console.log('PASS hosted stale implicit import rejected before write');
  stage='explicit recovery';
  await navigate(stale,'/account/creations');
  await showDrafts(stale,'explicit recovery');
  const row=stale.getByRole('listitem').filter({has:stale.getByText(title+' current',{exact:true})});
  await row.getByRole('link',{name:'Import guest draft'}).click();
  stage='explicit recovery payload';
  await field(stale).waitFor({timeout:25000});
  assert.equal(await field(stale).inputValue(),title+' current');
  assert.equal((await draft(a,id,d)).payload.title,title+' current');
  await wait(async()=> (await rows(stale)).length===0);
  console.log('PASS explicit recovery imports selected latest payload once');
  stage='second browser and foreign owner';
  const b=await context();assert.equal(await login(b,ownerEmail),id);
  const p2=await b.newPage();await open(p2,'/create?draft='+d);
  assert.equal(await field(p2).inputValue(),title+' current');
  await field(p2).fill(title+' edited');
  await wait(async()=> (await draft(b,id,d)).payload.title===title+' edited');
  await p2.getByText('Draft saved to your account',{exact:true}).waitFor({timeout:25000});
  await stale.reload({waitUntil:'domcontentloaded'});await field(stale).waitFor({timeout:25000});
  assert.equal(await field(stale).inputValue(),title+' edited');
  const c=await context(),other=await login(c,otherEmail);assert.notEqual(id,other);
  assert.ok(!(await list(c,other)).some(x=>x.id===d));
  await json(c,'/api/account/drafts?id='+d,other,404);
  await json(c,'/api/account/drafts?id='+d,id,409);
  const foreign=await c.newPage();await navigate(foreign,'/create?draft='+d);
  await foreign.getByText('This draft is unavailable for your account.',{exact:true}).waitFor({timeout:25000});
  console.log('PASS second browser sync and foreign-owner/fence denial');
  stage='exact immutable issue and lost reply';
  await p2.getByLabel('Number of players').selectOption('3');
  for(const name of ['Derek Jeter','Albert Pujols','Ichiro Suzuki']){
    await p2.getByRole('searchbox',{name:'Find a player'}).fill(name);
    await p2.getByRole('list',{name:'Matching players'}).getByText(name,{exact:true}).click({timeout:20000});
  }
  await p2.getByText('Draft saved to your account',{exact:true}).waitFor({timeout:25000});
  await wait(async()=>{const value=await draft(b,id,d);return value.payload.slots.length===3&&value.payload.slots.filter(Boolean).length===3;});
  const saved=await draft(b,id,d);assert.equal(saved.payload.title,title+' edited');
  const visibility=p2.getByRole('combobox',{name:'Visibility',exact:true});
  await p2.getByText('Checking public username…',{exact:true}).waitFor({state:'hidden'});
  if(await visibility.isVisible()){
    assert.equal(await visibility.inputValue(),'public');
    await visibility.selectOption('unlisted');
    await wait(async()=> (await draft(b,id,d)).payload.unlisted===true);
  }
  const expectedIssue={draftId:d,draftRevision:(await draft(b,id,d)).revision};
  let committed=false;
  await p2.route(ORIGIN+'/api/custom-lineup/create',async route=>{
    try{
      assert.equal(route.request().method(),'POST');
      assert.deepEqual(route.request().postDataJSON(),expectedIssue);
      assert.equal(route.request().headers()['x-expected-account-id'],id);
      const response=await route.fetch({headers:await headers(route.request().headers()),maxRedirects:0,timeout:20000});
      try{
        assert.equal(response.status(),201);
        const result=await response.json();assert.equal(result.puzzleId,'custom-lineup-v2-'+d);
        committed=true;
      }finally{await response.dispose();}
    }catch{/* Stage-level check below fails without leaking request details. */}
    await route.abort().catch(()=>{});
  },{times:1});
  await p2.getByRole('button',{name:'Save & share'}).click();
  await p2.getByText('Could not confirm issuance. Retry safely; this draft can only be issued once.',{exact:true}).waitFor({timeout:25000});
  assert.ok(committed);
  const receipt=await draft(b,id,d);
  assert.deepEqual(receipt,{kind:'issued',puzzleId:'custom-lineup-v2-'+d,revision:expectedIssue.draftRevision});
  assert.ok(!(await list(b,id)).some(x=>x.id===d));
  const [retry]=await Promise.all([p2.waitForResponse(r=>new URL(r.url()).pathname==='/api/custom-lineup/create'&&r.request().method()==='POST'),p2.getByRole('button',{name:'Save & share'}).click()]);
  assert.equal(retry.status(),201);
  assert.deepEqual(retry.request().postDataJSON(),expectedIssue);
  assert.equal((await retry.json()).puzzleId,receipt.puzzleId);
  await p2.getByText('Challenge issued.',{exact:true}).waitFor({timeout:25000});
  assert.deepEqual(await draft(b,id,d),receipt);
  assert.ok(!(await list(b,id)).some(x=>x.id===d));
  fixtures.delete(d);
  console.log('PASS immutable issuance and actual browser retry after lost reply');
  stage='ordinary adoption and cleanup';
  const e=await context(),q=await e.newPage();await open(q);await field(q).fill(title+' implicit');
  await wait(async()=>await intent(q)===title+' implicit');const d2=(await rows(q))[0].id;
  fixtures.set(d2,{context:e,id});
  await navigate(q,'/account');assert.equal(await login(e,ownerEmail,q),id);
  await wait(async()=>(await list(e,id)).some(x=>x.id===d2));
  const imported=await draft(e,id,d2);assert.equal(imported.payload.title,title+' implicit');
  await wait(async()=> (await rows(q)).length===0);
  console.log('PASS ordinary implicit adoption');
  stage='failed cloud save and closed-tab recovery';
  await open(q,'/create?draft='+d2);
  let blockedWrites=0;
  await q.route(ORIGIN+'/api/account/drafts',async route=>{
    if(route.request().method()==='POST'){blockedWrites++;await route.abort();}else await route.fallback();
  });
  await field(q).fill(title+' unsynced');
  await q.getByText('Could not confirm the save. Your changes are not yet synced.',{exact:true}).waitFor({timeout:25000});
  assert.ok(blockedWrites>0);
  assert.deepEqual(await draft(e,id,d2),imported);
  await q.close();
  const recovery=await e.newPage();await navigate(recovery,'/account/creations');
  await showDrafts(recovery,'unsynced recovery');
  await recovery.getByRole('listitem').filter({has:recovery.getByText(title+' unsynced',{exact:true})}).getByRole('link',{name:'Recover changes'}).click();
  stage='unsynced recovery payload';
  await field(recovery).waitFor({timeout:25000});
  assert.equal(await field(recovery).inputValue(),title+' unsynced');
  // Recovery is explicitly retriable if the interrupted save was not auto-resumed.
  await wait(async()=>{
    const observed=await draft(e,id,d2);
    if(observed.payload.title===title+' unsynced')return true;
    const retrySave=recovery.getByRole('button',{name:'Retry save'});
    if(await retrySave.isVisible())await retrySave.click();
    return false;
  });
  const recovered=await draft(e,id,d2);
  assert.ok(recovered.revision>imported.revision);
  await json(e,'/api/account/drafts',id,200,{method:'POST',data:{action:'discard',id:d2,revision:recovered.revision}});
  fixtures.delete(d2);
  console.log('PASS closed-tab unsynced recovery and synthetic draft discard');
  stage='unrelated fresh tab must not import';
  const f=await context(),originating=await f.newPage();await open(originating);
  await field(originating).fill(title+' fresh tab');
  await wait(async()=>await intent(originating)===title+' fresh tab');
  const d3=(await rows(originating))[0].id;await originating.close();
  const fresh=await f.newPage();await navigate(fresh,'/account');
  assert.equal(await intent(fresh),undefined);
  let unrelatedWrites=0;f.on('request',r=>{if(new URL(r.url()).pathname==='/api/account/drafts'&&r.method()==='POST')unrelatedWrites++;});
  assert.equal(await login(f,ownerEmail,fresh),id);
  await navigate(fresh,'/account/creations');
  await showDrafts(fresh,'fresh tab');
  const freshRow=fresh.getByRole('listitem').filter({has:fresh.getByText(title+' fresh tab',{exact:true})});
  await freshRow.getByRole('link',{name:'Import guest draft'}).waitFor({timeout:25000});
  assert.equal(unrelatedWrites,0);
  assert.ok(!(await list(f,id)).some(x=>x.id===d3));
  fixtures.set(d3,{context:f,id});
  await freshRow.getByRole('link',{name:'Import guest draft'}).click();
  stage='fresh tab payload';
  await field(fresh).waitFor({timeout:25000});
  assert.equal(await field(fresh).inputValue(),title+' fresh tab');
  const chosen=await draft(f,id,d3);assert.equal(chosen.payload.title,title+' fresh tab');
  await wait(async()=> (await rows(fresh)).length===0);
  await json(f,'/api/account/drafts',id,200,{method:'POST',data:{action:'discard',id:d3,revision:chosen.revision}});
  fixtures.delete(d3);
  console.log('PASS fresh-tab no implicit adoption, explicit recovery and cleanup');
  }
  stage='postflight';await binding();assertQaDay(request);
  if(['pause','comparison'].includes(request.mode)){
    console.log('PASS hosted '+request.mode+' behavior at protected QA origin; operator-acknowledged deployment '
      +bindingTarget.deployment+'; requires independent Vercel alias verification');
  }else{
    console.log('PASS hosted account candidate '+request.sha+' '+request.deployment+' '+(request.mode??'drafts')
      +'; operator must confirm final Vercel alias and binding');
  }
}catch{
  // Do not emit error objects, Playwright call logs, headers, cookies, OTPs or page HTML.
  console.error('FAIL hosted account candidate at '+stage);
  process.exitCode=1;
}finally{await cleanup();if(browser)await browser.close();}
