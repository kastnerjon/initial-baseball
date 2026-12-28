#!/usr/bin/env node
// QA-only, browser-level account/ownership/guest regression.
// Uses Supabase Admin to generate *synthetic email OTPs*, not Google credentials.
// The admin key never enters browser scripts, request headers or test output.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { assertCustomAccountQaEnvironment } from './qa-custom-account-safety.mjs';

const env = process.env;
assertCustomAccountQaEnvironment(env);
assert.equal(env.CUSTOM_V2_QA_ACCOUNT_ACCEPTANCE, 'true', 'Explicit QA-only acceptance opt-in required');
assert.ok(env.CUSTOM_V2_QA_PLAYWRIGHT_MODULE, 'Pinned Playwright module required');
const fixtureIds = env.CUSTOM_V2_QA_PLAYER_IDS.split(',');
assert.equal(new Set(fixtureIds).size, 10);
const webRoot = fileURLToPath(new URL('../', import.meta.url));
const nextBinary = fileURLToPath(new URL('../node_modules/next/dist/bin/next', import.meta.url));
const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: {persistSession:false, autoRefreshToken:false},
});
const { chromium } = await import(env.CUSTOM_V2_QA_PLAYWRIGHT_MODULE);
let server;
let browser;
const fixtureEmails = {
  owner:'qa-robot-owner-initial-baseball@example.com',
  friend:'qa-robot-friend-initial-baseball@example.com',
  other:'qa-robot-other-initial-baseball@example.com',
};
const testName = 'QA account browser regression ' + Date.now();
const recipe = ['debut_year','teams','position','stats'];

// Select three unambiguous display names from the existing reviewed fixture IDs.
// The real browser searches these names; outgoing requests must use the exact IDs.
const rawIndex = JSON.parse(readFileSync(new URL(
  '../../../packages/baseball-data/reports/canonical-runtime-payload/player-index.json', import.meta.url), 'utf8'));
const players = Array.isArray(rawIndex) ? rawIndex : rawIndex.players;
assert.ok(Array.isArray(players), 'Missing canonical fixture index');
const nameCounts = new Map();
const byId = new Map();
for (const player of players) {
  const name = player.displayName?.trim();
  if (!name) continue;
  const key = name.toLowerCase();
  nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  byId.set(player.playerId ?? player.id, { playerId: player.playerId ?? player.id, displayName: name });
}
const chosen = fixtureIds.map(id => byId.get(id)).filter(player => player
  && player.displayName.length >= 2 && player.displayName.length <= 100
  && nameCounts.get(player.displayName.toLowerCase()) === 1).slice(0,3);
assert.equal(chosen.length,3,'Need three unambiguous canonical fixtures from the pinned IDs');
const battingOrder = [chosen[2],chosen[0],chosen[1]];
const battingIds = battingOrder.map(player => player.playerId);

async function freePort() {
  const s=createServer();
  await new Promise((resolve,reject)=>{s.once('error',reject);s.listen(0,'127.0.0.1',resolve);});
  const address=s.address();
  assert.ok(address&&typeof address!=='string');
  await new Promise((resolve,reject)=>s.close(err=>err?reject(err):resolve()));
  return address.port;
}
async function start() {
  const port=await freePort();
  const base=new URL('http://localhost:'+port);
  const child=spawn(process.execPath,[nextBinary,'start','-H','127.0.0.1','-p',String(port)],{
    cwd:webRoot, stdio:['ignore','pipe','pipe'],
    env:{
      ...env, PORT:String(port), HOSTNAME:'127.0.0.1',
      VERCEL:'1', VERCEL_ENV:'preview',
      CREATOR_AUTH_ENABLED:'true', CREATOR_AUTH_SITE_URL:base.origin,
      CREATOR_AUTH_EMAIL_OTP_ENABLED:'true',
      ACCOUNT_PROFILE_ENABLED:'true',
      CUSTOM_LINEUP_ACCOUNT_DRAFTS_ENABLED:'true',
      CUSTOM_RESULT_ACCOUNT_LINKS_ENABLED:'true',
      CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED:'true',
      CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED:'true',
      CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED:'false',
      CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED:'true',
      CUSTOM_V2_COMPLETION_DISPLAY_ENABLED:'true',
      CUSTOM_LINEUP_CREATOR_ATTRIBUTION_ENABLED:'true',
      DAILY_PROGRESSION_SECRET:randomBytes(32).toString('hex'),
      CUSTOM_LINEUP_CREATION_BUDGET_SECRET:randomBytes(32).toString('hex'),
    },
  });
  // Consume server logs but do not echo them: secrets, IDs and hints stay private.
  child.stdout.resume();child.stderr.resume();
  for(let i=0;i<160;i++){
    if(child.exitCode!==null) break;
    try{const res=await fetch(base,{signal:AbortSignal.timeout(1200)});
      if(res.status===200)return {child,base};}catch{}
    await delay(250);
  }
  child.kill('SIGTERM');throw Error('QA localhost Next server did not become healthy');
}
async function jsonResponse(res,expected) {
  assert.equal(res.status(),expected,'Unexpected HTTP status');
  return res.json();
}
async function login(context,base,email){
  const {data,error}=await admin.auth.admin.generateLink({type:'magiclink',email});
  assert.ifError(error);
  const otp=data?.properties?.email_otp;
  if (!/^[0-9]{6}$/.test(otp??'')) throw Error('QA Auth did not issue a six-digit test OTP');
  // Use the same server-side OTP verification route as real email sign-in.
  // Do not print a token or URL. Browser context shares cookies with request.
  let response;
  try {
    response=await context.request.post(new URL('/api/account/auth/verify',base).href,{
      headers:{origin:base.origin},form:{email,token:otp},maxRedirects:0,
    });
  } catch { throw Error('QA email OTP verification request did not complete'); }
  assert.equal(response.status(),303,'QA email OTP sign-in failed');
  assert.equal(new URL(response.headers().location).pathname,'/account');
  assert.equal(new URL(response.headers().location).search,'',
    'QA email OTP was rejected');
  const session=await jsonResponse(
    await context.request.get(new URL('/api/account/session',base).href),200);
  assert.match(session.accountId??'',/^[a-f0-9-]{36}$/);
  assert.equal(session.accountId,data.user.id,'Different account was verified');
  return session.accountId;
}
async function assertProfile(browser, context, page, base, accountId) {
  const url=new URL('/api/account/profile',base).href;
  const headers={origin:base.origin,'x-expected-account-id':accountId};
  const read=async c=>jsonResponse(await c.request.get(url,{headers}),200);
  const original=await read(context);
  const second=await browser.newContext({serviceWorkers:'block'});
  const alias='QA Profile '+randomBytes(4).toString('hex');
  const edited={alias,showAnonymous:false};
  const nickname=page.getByLabel('Leaderboard name',{exact:true});
  const edit=page.getByRole('button',{name:'Edit name',exact:true});
  const save=page.getByRole('button',{name:'Save name',exact:true});
  const openEditor=async()=>{await edit.or(nickname).first().waitFor();if(await edit.isVisible())await edit.click();await nickname.waitFor();};
  try {
    await openEditor();
    assert.equal(await page.getByLabel('Show as Anonymous',{exact:true}).count(),0);
    await page.getByText(fixtureEmails.owner,{exact:true}).waitFor();
    await nickname.fill(' '+alias+' ');
    const sessionUrl=new URL('/api/account/session?view=identity',base).href;
    let releaseSession;
    const hold=new Promise(resolve=>{releaseSession=resolve;});
    await page.route(sessionUrl,async route=>{await hold;await route.continue();},{times:1});
    const checking=page.waitForRequest(sessionUrl);
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await checking;
    try {
      await page.getByText('Checking account…',{exact:true}).waitFor();
      await nickname.waitFor({state:'hidden'});
      assert.equal(await nickname.count(),1,'Draft editor must remain mounted');
    } finally {releaseSession();}
    await nickname.waitFor();
    assert.equal(await nickname.inputValue(),' '+alias+' ');
    await save.click();
    await page.getByText('Profile saved.',{exact:true}).waitFor();
    assert.deepEqual(await read(context),edited);
    await page.reload();
    await page.getByText(alias,{exact:true}).waitFor();
    await openEditor();
    assert.equal(await nickname.inputValue(),alias);
    assert.equal(await login(second,base,fixtureEmails.owner),accountId);
    assert.deepEqual(await read(second),edited);
    const pair=[{alias:'QA Race A',showAnonymous:false},{alias:'QA Race B',showAnonymous:false}];
    const saves=await Promise.all([context,second].map((c,i)=>c.request.post(url,{headers,data:pair[i]})));
    for(const response of saves)assert.equal(response.status(),200);
    const actual=await read(context);
    assert.ok(pair.some(value=>value.alias===actual.alias&&value.showAnonymous===actual.showAnonymous));
    await page.reload();
    await openEditor();
    const recovered={alias:'QA Recovered',showAnonymous:false};
    await nickname.fill(recovered.alias);
    let lost=false;
    await page.route(url,async route=>{
      if(route.request().method()==='POST'&&!lost){
        const response=await route.fetch();assert.equal(response.status(),200);
        lost=true;await route.abort();return;
      }
      await route.continue();
    });
    await save.click();
    await page.getByText('Could not confirm the save. Reload your profile to check.',{exact:true}).waitFor();
    assert.ok(lost);
    await page.getByRole('button',{name:'Reload profile'}).click();
    await openEditor();
    assert.equal(await nickname.inputValue(),recovered.alias);
    assert.deepEqual(await read(second),recovered);
    await page.getByText('An earlier unconfirmed save may still finish. Reload to check the latest stored settings.',{exact:true}).waitFor();
    await page.unroute(url);
    await nickname.fill('');
    assert.equal(await save.isDisabled(),true);
    for(const invalid of [{alias:null,showAnonymous:false},{alias:'QA hidden',showAnonymous:true}]){
      assert.equal((await context.request.post(url,{headers,data:invalid})).status(),400);
    }
    assert.deepEqual(await read(second),recovered);
    await nickname.fill(recovered.alias);
    await save.click();
    await page.getByText('Profile saved.',{exact:true}).waitFor();
    console.log('PASS isolated account profile browser: private email, required name, edit, second device, atomic saves, lost response readback');
  } finally {
    await page.unroute(url);
    await second.close();
    // Restore valid fixture preference; leave a valid named fixture for the remaining QA flow.
    const restore=original.alias&&!original.showAnonymous&&original.alias.toLowerCase()!=='anonymous'
      ? original : {alias:'QA Creator',showAnonymous:false};
    assert.equal((await context.request.post(url,{headers,data:restore})).status(),200);
  }
  await page.reload();
  await page.getByRole('link',{name:'Drafts',exact:true}).waitFor();
  assert.equal(await page.getByText('Sign in to save and share.',{exact:false}).count(),0);
}

async function loginThroughBrowser(context,page,email) {
  const {data,error}=await admin.auth.admin.generateLink({type:'magiclink',email});
  assert.ifError(error);
  const otp=data?.properties?.email_otp;
  if (!/^[0-9]{6}$/.test(otp??'')) throw Error('QA Auth did not issue a six-digit test OTP');
  const form=page.locator('form[action="/api/account/auth/verify"]');
  let response;
  try {
    await form.getByLabel('Email',{exact:true}).fill(email);
    await form.getByLabel('Six-digit code').fill(otp);
    [response]=await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).pathname==='/api/account/auth/verify' && r.request().method()==='POST'),
      form.getByRole('button',{name:'Verify code'}).click(),
    ]);
  } catch {
    // Playwright call logs can include input values. Do not rethrow an OTP
    // interaction error with its original message or cause.
    throw Error('QA browser OTP interaction did not complete');
  }
  assert.equal(response.status(),303,'QA browser email OTP sign-in failed');
  await page.getByLabel('Player profile').waitFor();
  const session=await jsonResponse(
    await context.request.get(new URL('/api/account/session',page.url()).href),200);
  assert.match(session.accountId??'',/^[a-f0-9-]{36}$/);
  assert.equal(session.accountId,data.user.id,'Different account was verified');
  return session.accountId;
}

async function selectCreatorPlayer(page,player) {
  await page.getByRole('searchbox',{name:'Find a player'}).fill(player.displayName);
  const name=page.getByRole('list',{name:'Matching players'})
    .getByText(player.displayName,{exact:true});
  await name.waitFor();
  await name.click();
}

async function assertRestoredDraft(page) {
  const rows=page.locator('.custom-lineup-slots > li');
  await rows.nth(2).getByText(battingOrder[2].displayName,{exact:false}).waitFor();
  assert.equal(await rows.count(),3);
  assert.equal(await page.getByLabel('Number of players').inputValue(),'3');
  assert.equal(await page.getByLabel('Lineup name').inputValue(),testName);
  for (const [index,player] of battingOrder.entries()) {
    assert.ok((await rows.nth(index).innerText()).includes(player.displayName),'Batting order changed');
  }
  for (const [index,hint] of recipe.entries()) {
    assert.equal(await page.getByLabel('Hint '+(index+1),{exact:true}).inputValue(),hint);
  }
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(button=>button.textContent?.trim()==='Save & share'&&!button.disabled));
  assert.equal(await page.getByRole('button',{name:'Save & share'}).isEnabled(),true);
}

function attempt(base,id,action) {
  return new URL('/api/custom-lineup/challenges/'+id+'/attempt/'+action,base).href;
}
async function bootstrap(context,base,id,mode,localHints=false){
  const res=await context.request.post(attempt(base,id,'bootstrap'),{
    headers:{origin:base.origin,...(localHints?{'x-ib-hints':'current-v1'}:{})},
  });
  const data=await jsonResponse(res,200);
  assert.equal(data.attemptMode,mode,'Unexpected creator/guest mode');
  return data;
}
const running=await start();
server=running.child;
const base=running.base;
try {
  browser=await chromium.launch({headless:true});
  const owner=await browser.newContext({serviceWorkers:'block'});
  let ownerPage=await owner.newPage();
  await ownerPage.goto(new URL('/create',base).href);
  const guest=await browser.newContext({serviceWorkers:'block'});
  assert.deepEqual(await jsonResponse(
    await guest.request.get(new URL('/api/account/session',base).href),200),
    {accountId:null},'Guest accidentally carried an auth session');
  assert.equal((await guest.request.get(new URL('/api/account/creations',base).href)).status(),401);
  assert.deepEqual(await jsonResponse(
    await owner.request.get(new URL('/api/account/session',base).href),200),{accountId:null});

  // Only loopback QA needs simulated ingress headers. Forward the actual browser
  // request to the real Next server; never mock the response or modify production.
  const createUrl=new URL('/api/custom-lineup/create',base).href;
  const ip='192.0.2.'+(10+randomBytes(1)[0]%200);
  await ownerPage.route(createUrl, route=>route.continue({
    headers:{...route.request().headers(),'x-forwarded-for':ip,'x-vercel-forwarded-for':ip},
  }));
  await ownerPage.getByLabel('Number of players').selectOption('3');
  await ownerPage.getByLabel('Lineup name').fill(testName);
  for (const player of chosen) await selectCreatorPlayer(ownerPage,player);
  await ownerPage.getByLabel('Actions for slot 3: '+chosen[2].displayName).click();
  await ownerPage.getByLabel('Move player in slot 3').selectOption('0');
  await ownerPage.getByLabel('Hint 1',{exact:true}).selectOption('debut_year');
  await assertRestoredDraft(ownerPage);
  const guestRecords=page=>page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('initial-baseball-custom-creator-draft-v1:guest-v3:')).sort());
  const firstGuestRecords=await guestRecords(ownerPage);
  assert.equal(firstGuestRecords.length,1,'Exactly one original guest draft');
  for(let i=0;i<3;i++){
    await ownerPage.reload();await assertRestoredDraft(ownerPage);
    assert.deepEqual(await guestRecords(ownerPage),firstGuestRecords,'Reload must not create a guest copy');
  }

  // Close the guest tab, then open a fresh tab in the same browser context.
  await ownerPage.close();
  ownerPage=await owner.newPage();
  await ownerPage.goto(new URL('/create',base).href);
  await assertRestoredDraft(ownerPage);
  assert.deepEqual(await guestRecords(ownerPage),firstGuestRecords,'Reopen must retain the original guest draft');
  await ownerPage.getByLabel('Lineup name').fill(testName+' edit');
  await ownerPage.getByLabel('Lineup name').fill(testName);
  assert.deepEqual(await guestRecords(ownerPage),firstGuestRecords,'Sequential editing must retain the original guest draft');
  // Returning from account navigation may restore a frozen page rather than
  // remount it. Either path must preserve the same logical guest draft.
  await ownerPage.goto(new URL('/account',base).href);
  await ownerPage.goBack();
  await assertRestoredDraft(ownerPage);
  await ownerPage.getByLabel('Lineup name').fill(testName+' return');
  await ownerPage.getByLabel('Lineup name').fill(testName);
  assert.deepEqual(await guestRecords(ownerPage),firstGuestRecords,'History return must retain the original guest draft');
  // A simultaneous unchanged editor is a selection, not a new browser copy.
  // Sign in from that editor after the original closes to prove exact adoption.
  const contender=await owner.newPage();
  await contender.goto(new URL('/create',base).href);
  await assertRestoredDraft(contender);
  assert.deepEqual(await guestRecords(contender),firstGuestRecords,'Unchanged contending editor must not copy');
  await ownerPage.close();ownerPage=contender;
  await ownerPage.route(createUrl,route=>route.continue({headers:{...route.request().headers(),'x-forwarded-for':ip,'x-vercel-forwarded-for':ip}}));

  const rejected=ownerPage.waitForResponse(response=>response.url()===createUrl);
  await ownerPage.getByRole('button',{name:'Save & share'}).click();
  assert.equal((await rejected).status(),401,'Unsigned creator must not issue a challenge');
  await ownerPage.getByRole('link',{name:'Sign in to save this lineup'}).click();
  await ownerPage.getByRole('button',{name:'Verify code'}).waitFor();
  const ownerId=await loginThroughBrowser(owner,ownerPage,fixtureEmails.owner);
  const profileUrl=new URL('/api/account/profile',base).href;
  assert.equal((await guest.request.get(profileUrl,{headers:{'x-expected-account-id':ownerId}})).status(),401);
  await assertProfile(browser,owner,ownerPage,base,ownerId);
  await ownerPage.getByRole('link',{name:'Drafts',exact:true}).click();
  await ownerPage.locator('button[aria-pressed="true"]').filter({hasText:/^Drafts/}).waitFor();
  assert.equal(new URL(ownerPage.url()).searchParams.get('tab'),'drafts');
  await ownerPage.getByRole('listitem').filter({has:ownerPage.getByText(testName,{exact:true})}).getByRole('link',{name:'Resume draft'}).click();
  await assertRestoredDraft(ownerPage);
  const draftId=new URL(ownerPage.url()).searchParams.get('draft');
  assert.match(draftId??'',/^[a-f0-9-]{36}$/);
  const draftEndpoint=new URL('/api/account/drafts',base);
  const draftHeaders={'x-expected-account-id':ownerId,origin:base.origin};
  const otherDraftDevice=await browser.newContext({serviceWorkers:'block'});
  try{
    assert.equal(await login(otherDraftDevice,base,fixtureEmails.owner),ownerId);
    const draftPage=await otherDraftDevice.newPage();
    await draftPage.goto(new URL('/create?draft='+draftId,base).href);
    await assertRestoredDraft(draftPage);
    // A failed save on a newly created draft must be recoverable from My Creations
    // even after the editing tab disappears, without presenting it as synced.
    const interrupted=await otherDraftDevice.newPage();
    await interrupted.route('**/api/account/drafts',route=>route.request().method()==='POST'?route.abort():route.continue());
    await interrupted.goto(new URL('/create?new=1',base).href);
    await interrupted.getByLabel('Lineup name').fill(testName+' recover');
    await interrupted.getByText('Could not confirm the save. Your changes are not yet synced.',{exact:true}).waitFor();
    await interrupted.close();
    const recoveryPage=await otherDraftDevice.newPage();
    await recoveryPage.goto(new URL('/account/creations',base).href);
    await recoveryPage.getByRole('button',{name:/^Drafts/}).click();
    const pendingRow=recoveryPage.getByRole('listitem').filter({has:recoveryPage.getByText(testName+' recover',{exact:true})});
    await pendingRow.getByRole('link',{name:'Recover changes'}).click();
    await recoveryPage.getByText('Draft saved to your account',{exact:true}).waitFor();
    await recoveryPage.goto(new URL('/account/creations',base).href);
    await recoveryPage.getByRole('button',{name:/^Drafts/}).click();
    const recoveredRow=recoveryPage.getByRole('listitem').filter({has:recoveryPage.getByText(testName+' recover',{exact:true})});
    await recoveredRow.getByRole('button',{name:'Discard draft'}).click();
    await recoveredRow.getByRole('button',{name:'Confirm discard'}).click();
    await recoveredRow.waitFor({state:'hidden'});
    await recoveryPage.close();
    await draftPage.getByLabel('Lineup name').fill(testName+' revised');
    await draftPage.getByText('Draft saved to your account',{exact:true}).waitFor();
    await ownerPage.reload();
    await ownerPage.getByLabel('Lineup name').waitFor();
    assert.equal(await ownerPage.getByLabel('Lineup name').inputValue(),testName+' revised');
    await ownerPage.getByLabel('Lineup name').fill(testName);
    await ownerPage.getByText('Draft saved to your account',{exact:true}).waitFor();
    await draftPage.goto(new URL('/create?new=1',base).href);
    await draftPage.getByLabel('Lineup name').fill(testName+' second');
    await draftPage.getByText('Draft saved to your account',{exact:true}).waitFor();
    await draftPage.goto(new URL('/account/creations',base).href);
    await draftPage.getByRole('button',{name:/^Drafts/}).click();
    const secondRow=draftPage.getByRole('listitem').filter({has:draftPage.getByText(testName+' second',{exact:true})});
    await secondRow.getByRole('button',{name:'Discard draft'}).click();
    await secondRow.getByRole('button',{name:'Confirm discard'}).click();
    await secondRow.waitFor({state:'hidden'});
    const list=await jsonResponse(await owner.request.get(draftEndpoint.href,{headers:draftHeaders}),200);
    assert.ok(list.drafts.some(d=>d.id===draftId));
    assert.ok(!list.drafts.some(d=>d.title===testName+' second'));
  }finally{await otherDraftDevice.close();}
  await ownerPage.getByLabel('Lineup name').waitFor();
  const savedDraft=await jsonResponse(await owner.request.get(draftEndpoint.href+'?id='+draftId,{headers:draftHeaders}),200);
  assert.deepEqual(savedDraft.payload.slots.map(slot=>slot.playerId),battingIds);
  assert.deepEqual(savedDraft.payload.hintTypes,recipe);

  const issuedResponse=ownerPage.waitForResponse(response=>response.url()===createUrl);
  await ownerPage.getByRole('button',{name:'Save & share'}).click();
  const creation=await issuedResponse;
  assert.deepEqual(creation.request().postDataJSON(),{draftId,draftRevision:savedDraft.revision},
    'Issuance must select the exact stored revision without client roster overrides');
  const issued=await jsonResponse(creation,201);
  assert.deepEqual(Object.keys(issued),['puzzleId'],
    'Creation must not leak owner secret or hidden player IDs');
  const id=issued.puzzleId;
  assert.equal(id,'custom-lineup-v2-'+draftId);
  const replay=await jsonResponse(await owner.request.post(createUrl,{headers:draftHeaders,data:{draftId,draftRevision:savedDraft.revision}}),201);
  assert.equal(replay.puzzleId,id,'Issuance retry must return the same immutable lineup');
  const remainingDrafts=await jsonResponse(await owner.request.get(draftEndpoint.href,{headers:draftHeaders}),200);
  assert.ok(!remainingDrafts.drafts.some(d=>d.id===draftId));
  assert.match(id,/^custom-lineup-v2-[0-9a-f-]{36}$/);
  await ownerPage.getByText('Challenge issued.').waitFor();
  await owner.grantPermissions(['clipboard-read','clipboard-write'],{origin:base.origin});
  await ownerPage.getByRole('button',{name:'Copy challenge link'}).click();
  await ownerPage.getByText('Challenge link copied.').waitFor();
  const friendLink=await ownerPage.evaluate(()=>navigator.clipboard.readText());
  assert.equal(friendLink,new URL('/custom/'+id,base).href);
  assert.equal(await ownerPage.getByLabel('Challenge link').inputValue(),friendLink);

  const ownerCreations=await jsonResponse(
    await owner.request.get(new URL('/api/account/creations',base).href),200);
  assert.ok(ownerCreations.creations.some(x=>x.puzzleId===id&&x.title===testName),
    'Owner cannot retrieve new challenge');
  await bootstrap(owner,base,id,'creator_preview');
  const ownerSubmit=await owner.request.post(attempt(base,id,'submit'),{headers:{origin:base.origin}});
  assert.equal(ownerSubmit.status(),403,'Creator could submit competitively');
  const ownerGame=await owner.newPage();
  await ownerGame.goto(new URL('/custom/'+id,base).href);
  await ownerGame.getByRole('link',{name:'View lineup & stats'}).click();
  await ownerGame.waitForURL(new URL('/account/creations/'+id,base).href);
  const ownerReport=ownerGame.getByRole('main');
  await ownerReport.getByText('No eligible finishes yet.').waitFor();
  assert.deepEqual(await ownerReport.locator('tbody th').allTextContents(),battingOrder.map(p=>p.displayName));
  await ownerGame.close();
  const readReport=(context,account)=>context.request.get(new URL('/api/account/creator-report',base).href,{
    headers:{'x-creator-lineup':id,'x-creator-context':account},
  });
  const attributionUrl=new URL('/api/account/creations/'+id+'/attribution',base).href;
  const originHeader={origin:base.origin};
  const displayUrl=new URL('/api/custom-lineup/challenges/'+id+'/completion/display',base).href;
  const compare=(context,active=false)=>context.request.post(attempt(base,id,'comparison'),{
    headers:{...originHeader,...(active?{'x-ib-comparison':'active-v1'}:{})},
  });
  assert.deepEqual(await jsonResponse(await owner.request.get(attributionUrl),200),{alias:null});
  assert.equal((await compare(owner,true)).status(),403);

  // Second browser, SAME verified account: no creator cookie, still excluded.
  const owner2=await browser.newContext({serviceWorkers:'block'});
  assert.equal(await login(owner2,base,fixtureEmails.owner),ownerId);
  await bootstrap(owner2,base,id,'creator_preview');
  assert.equal((await owner2.request.post(attempt(base,id,'submit'),{
    headers:{origin:base.origin}})).status(),403);
  const owner2Creations=await jsonResponse(
    await owner2.request.get(new URL('/api/account/creations',base).href),200);
  assert.ok(owner2Creations.creations.some(x=>x.puzzleId===id));
  const creationsPage=await owner2.newPage();
  await creationsPage.goto(new URL('/account/creations',base).href);
  await creationsPage.getByRole('heading',{name:'My Creations'}).waitFor();
  await creationsPage.getByRole('searchbox',{name:'Search lineups'}).fill(testName);
  await creationsPage.getByRole('button',{name:'Search',exact:true}).click();
  const savedRow=creationsPage.getByRole('listitem')
    .filter({has:creationsPage.getByText(testName,{exact:true})});
  await savedRow.getByRole('link').click();
  await creationsPage.waitForURL(new URL('/account/creations/'+id,base).href);
  const savedLineup=creationsPage.getByRole('main');
  await savedLineup.getByRole('button',{name:'Share',exact:true}).click();
  assert.equal(await savedLineup.getByRole('link',{name:'Open friend link'}).getAttribute('href'),
    new URL(friendLink).pathname);
  await owner2.grantPermissions(['clipboard-read','clipboard-write'],{origin:base.origin});
  await savedLineup.getByRole('button',{name:'Copy friend link'}).click();
  await savedLineup.getByText('Link copied.',{exact:true}).waitFor();
  assert.equal(await creationsPage.evaluate(()=>navigator.clipboard.readText()),friendLink);

  assert.equal(await savedLineup.getByText('Creator credit',{exact:true}).count(),0);
  await savedLineup.getByRole('heading',{name:'Lineup',exact:true}).waitFor();
  // Seed a legacy public alias to exercise removal without offering an alias editor.
  assert.equal((await owner.request.post(attributionUrl,{headers:originHeader,data:{alias:'QA Creator'}})).status(),200);
  assert.deepEqual(await jsonResponse(await owner.request.get(attributionUrl),200),{alias:'QA Creator'});


  // Independent guest: no account, full competitive first attempt, idempotent admission.
  // Avoid racing two independent first bootstraps before either cookie is stored.
  const guestPage=await guest.newPage();
  let guestHintRequests=0;
  guestPage.on('request', request=>{if(request.url()===attempt(base,id,'hint')) guestHintRequests++;});
  const opened=guestPage.waitForResponse(response=>response.url()===attempt(base,id,'bootstrap'));
  await guestPage.goto(friendLink);
  const opening=await jsonResponse(await opened,200);
  assert.equal(opening.attemptMode,'reserved');
  assert.equal(opening.atBats.length,3);
  assert.deepEqual(await jsonResponse(await compare(guest,true),200),{
    atBatCount:3,peerCount:0,buckets:[],leaderboard:[],
  });
  assert.equal((await compare(guest)).status(),403);
  assert.ok(battingIds.every(answer=>!JSON.stringify(opening).includes(answer)),
    'Unrevealed answer leaked into guest bootstrap');
  for (const [index,player] of battingOrder.entries()) {
    // Keep the first batter a home run for the friend's exact 4.0-point average.
    // On batter two, an anonymous recipient must retain the earned hint across
    // refresh and submit its signed depth (a triple, not an unearned home run).
    if (index===1) {
      const clue=guestPage.locator('.hint-slot-debut_year.revealed-hint .hint-value');
      await guestPage.getByRole('button',{name:'Reveal hint'}).click();
      await clue.waitFor();
      const year=await clue.innerText();
      assert.match(year,/^(18|19|20|21)[0-9]{2}$/);
      await guestPage.reload();
      await clue.waitFor();
      assert.equal(await clue.innerText(),year,'Anonymous hint changed after refresh');
      assert.deepEqual(await jsonResponse(await guest.request.get(new URL('/api/account/session',base).href),200),
        {accountId:null},'Guest hint recovery unexpectedly required sign-in');
    }
    await guestPage.getByLabel('Guess the player').fill(player.displayName);
    const option=guestPage.getByRole('list',{name:'Matching players'})
      .getByText(player.displayName,{exact:true});
    await option.waitFor();
    await option.click();
    const delivered=guestPage.waitForResponse(response=>response.url()===attempt(base,id,'resolve'));
    await guestPage.getByRole('button',{name:'Submit Guess'}).click();
    const response=await delivered;
    assert.equal(response.request().postDataJSON().submittedPlayerId,player.playerId);
    const resolved=await jsonResponse(response,200);
    assert.equal(resolved.kind,'terminal');
    assert.equal(resolved.result.outcome,index===1?'3B':'HR');
    assert.equal(resolved.result.revealedCount,index===1?1:0);
    assert.equal(resolved.completed,index===2);
    const next=guestPage.getByRole('button',{name:index===2?'View results':'Next At Bat',exact:true});
    if (index===2) {
      const admitted=guestPage.waitForResponse(response=>response.url()===attempt(base,id,'submit'));
      await next.click();
      assert.deepEqual(await jsonResponse(await admitted,201),{status:'created'});
    } else {
      await next.click();
      if (index===0) {
        await guestPage.reload();
        await guestPage.getByLabel('Guess the player').waitFor();
      }
    }
  }
  assert.deepEqual(await jsonResponse(await guest.request.post(attempt(base,id,'submit'),{
    headers:{origin:base.origin}}),200),{status:'existing'});
  await guestPage.getByRole('region',{name:'Share Result',exact:true}).locator('.share-text').waitFor();
  await guestPage.getByRole('button',{name:'Your results',exact:true,expanded:false}).waitFor();
  assert.equal(guestHintRequests,0,'Anonymous local hint must not call the server');
  await guestPage.getByRole('heading',{name:testName,exact:true}).waitFor();
  await guestPage.locator('.compact-puzzle-meta').waitFor();
  assert.equal(await guestPage.locator('.compact-puzzle-meta').innerText(),'Created by QA Creator');
  assert.deepEqual(await jsonResponse(await guest.request.get(displayUrl),200),{status:'not_set'});
  await guestPage.getByLabel('Display name (optional)').fill('QA Guest');
  await guestPage.getByRole('button',{name:'Save name',exact:true}).click();
  await guestPage.getByText('Name saved:',{exact:false}).waitFor();
  const shareRegion=guestPage.getByRole('region',{name:'Share Result',exact:true});
  await shareRegion.getByRole('heading',{name:'Share Result',exact:true}).waitFor();
  assert.equal(await shareRegion.getByRole('button',{name:'Share Result',exact:true}).count(),0);
  assert.ok(await shareRegion.locator('.share-copy-inline').isVisible());
  const share=await guestPage.locator('.share-text').innerText();
  assert.ok(share.includes(new URL('/custom/'+id,base).href));
  assert.ok(share.includes('\n11 PTS\n'));
  assert.equal(share.match(/^[A-Z0-9]+: [0-4](?:\.5)? PTS$/gm)?.length,3);
  assert.ok(share.startsWith(testName+'\nby Initial Baseball'));
  for(const privateValue of ['QA Creator','QA Guest',...fixtureIds]) assert.ok(!share.includes(privateValue));

  // Different authenticated account remains eligible as a player, not an owner.
  const friend=await browser.newContext({serviceWorkers:'block'});
  const friendId=await login(friend,base,fixtureEmails.friend);
  assert.notEqual(friendId,ownerId,'QA friend and owner identities must differ');
  assert.equal((await readReport(friend,friendId)).status(),404);
  const friendProfileHeaders={origin:base.origin,'x-expected-account-id':friendId};
  const friendProfile=await jsonResponse(await friend.request.get(profileUrl,{headers:friendProfileHeaders}),200);
  assert.equal((await friend.request.get(profileUrl,{headers:{'x-expected-account-id':ownerId}})).status(),409);
  assert.equal((await friend.request.post(profileUrl,{headers:{origin:base.origin,'x-expected-account-id':ownerId},
    data:{alias:'Wrong account',showAnonymous:true}})).status(),409);
  assert.deepEqual(await jsonResponse(await friend.request.get(profileUrl,{headers:friendProfileHeaders}),200),friendProfile);
  const friendCreations=await jsonResponse(
    await friend.request.get(new URL('/api/account/creations',base).href),200);
  assert.ok(!friendCreations.creations.some(x=>x.puzzleId===id),
    'Different account could enumerate private ownership');
  assert.equal((await friend.request.post(attributionUrl,{
    headers:originHeader,data:{alias:'Different account'},
  })).status(),404);
  const friendOpening=await bootstrap(friend,base,id,'reserved',true);
  assert.equal(friendOpening.atBats.length,3);
  assert.equal(friendOpening.hintBundle.hints[0].hintType,'debut_year');
  // The exact browser attempt alone is no longer authority to advance a
  // bound active game. A signed-out or different noncreator account must fail.
  const attemptCookies=(await friend.cookies()).filter(c=>
    c.name.startsWith('ib-custom-lineup-v2-attempt-'));
  assert.equal(attemptCookies.length,1,'Missing scoped Custom browser credential');
  const shared=await browser.newContext({serviceWorkers:'block',
    storageState:{cookies:attemptCookies,origins:[]}});
  let otherId;
  try {
    assert.equal((await shared.request.post(attempt(base,id,'bootstrap'),{
      headers:originHeader})).status(),403,'Signed-out browser advanced owned game');
    otherId=await login(shared,base,fixtureEmails.other);
    assert.ok(otherId!==friendId&&otherId!==ownerId,'Distinct QA identity required');
    assert.equal((await shared.request.post(attempt(base,id,'resolve'),{
      headers:originHeader,data:{progressionToken:friendOpening.progressionToken,giveUp:true},
    })).status(),403,'Different account advanced owned game');
    // A creator on the same browser still gets a preview, but cannot
    // permanently disqualify another verified player's bound attempt.
    assert.equal(await login(shared,base,fixtureEmails.owner),ownerId);
    await bootstrap(shared,base,id,'creator_preview');
    assert.equal((await shared.request.post(attempt(base,id,'resolve'),{
      headers:originHeader,data:{progressionToken:friendOpening.progressionToken,giveUp:true},
    })).status(),403,'Creator advanced foreign bound game');
    const {data:bound,error:be}=await admin.from('custom_nine_attempt_states')
      .select('revision,creator_seen,result_account_bound,result_account_id,result_account_verified_revision')
      .eq('challenge_id',id).eq('result_account_id',friendId).single();
    assert.ifError(be);
    assert.deepEqual(bound,{revision:0,creator_seen:false,result_account_bound:true,
      result_account_id:friendId,result_account_verified_revision:0});
  } finally { await shared.close(); }
  const peerSnapshot=await jsonResponse(await compare(friend,true),200);
  assert.equal(peerSnapshot.peerCount,1);
  assert.deepEqual(peerSnapshot.leaderboard,[{rank:1,points:11,displayName:'QA Guest',isSelf:false}]);
  const friendPage=await friend.newPage();
  const friendCreationsLoaded=friendPage.waitForResponse(response=>
    response.url()===new URL('/api/account/creations',base).href&&response.status()===200);
  await friendPage.goto(new URL('/account/creations',base).href);
  await friendPage.getByRole('heading',{name:'My Creations'}).waitFor();
  await friendCreationsLoaded;
  await friendPage.getByText('Loading creations…',{exact:true}).waitFor({state:'hidden'});
  // Next.js mounts a global route announcer with role="alert". Only alerts
  // inside the actual My Creations content indicate a failed ownership view.
  const friendContent=friendPage.getByRole('main');
  assert.equal(await friendContent.getByRole('alert').count(),0,
    'My Creations reported an application error');
  // Require a successful rendered response, not just the absence of the
  // owner's lineup (which would also be true for an empty or failed page).
  if (friendCreations.creations.length===0) {
    await friendContent.getByText('No saved lineups yet.',{exact:true}).waitFor();
  } else {
    for (const creation of friendCreations.creations) {
      await friendContent.locator('a[href="/account/creations/'+encodeURIComponent(creation.puzzleId)+'"]').waitFor();
    }
  }
  assert.equal(await friendContent.locator('li a[href^="/account/creations/"]').count(),
    friendCreations.creations.length,'My Creations did not render the verified account results');
  assert.equal(await friendContent.getByText(testName,{exact:true}).count(),0,
    'My Creations displayed a lineup from a different account');
  const hintUrl=attempt(base,id,'hint');
  const resolveUrl=attempt(base,id,'resolve');
  let hintRequests=0;
  friendPage.on('request', request=>{if(request.url()===hintUrl) hintRequests++;});
  const clue=friendOpening.hintBundle.hints[0].hintValue;
  const revealedClue=friendPage.locator('.revealed-hint .hint-value').filter({hasText:clue});
  await friendPage.goto(new URL('/custom/'+id,base).href);
  await friendPage.getByLabel('Current at-bat average: 4.0 points').waitFor();
  await friendPage.locator('.active-leaderboard-disclosure summary').click();
  await friendPage.getByText('QA Guest',{exact:true}).waitFor();
  await friendPage.getByRole('button',{name:'Reveal hint'}).click();
  await revealedClue.waitFor();
  await friendPage.reload();
  await revealedClue.waitFor();
  for (let pitch=1;pitch<=3;pitch++) {
    await friendPage.locator('.button-give-up').click();
    const delivered=friendPage.waitForResponse(response=>response.url()===resolveUrl);
    await friendPage.locator('.give-up-confirmation-yes').click();
    const resolved=await jsonResponse(await delivered,200);
    assert.equal(resolved.result.outcome,'K');
    assert.equal(resolved.result.revealedCount,pitch===1?1:0);
    assert.equal(resolved.completed,pitch===3);
    await friendPage.getByText('How everyone scored on this at-bat').waitFor();
    await friendPage.getByRole('button',{
      name:pitch===3?'View results':'Next At Bat',exact:true,
    }).click();
  }
  await friendPage.getByRole('region',{name:'Share Result',exact:true}).locator('.share-text').waitFor();
  await friendPage.getByRole('button',{name:'Your results',exact:true,expanded:false}).waitFor();
  await friendPage.getByRole('button',{name:'Leaderboard',exact:true}).click();
  await friendPage.getByText('QA Guest',{exact:true}).waitFor();
  assert.equal(hintRequests,0,'Revealing an authorized hint should not call the server');
  assert.deepEqual(await jsonResponse(await friend.request.post(attempt(base,id,'submit'),{
    headers:originHeader}),200),{status:'existing'});

  const ranked=await jsonResponse(await compare(friend),200);
  assert.equal(ranked.ownPoints,0);
  assert.equal(ranked.ownRank,2);
  assert.equal(ranked.eligibleCount,2);
  await creationsPage.reload();
  await savedLineup.getByText('5.5/12',{exact:true}).waitFor();
  await savedLineup.getByRole('button',{name:'Share',exact:true}).click();
  await savedLineup.getByRole('button',{name:'Remove public name'}).click();
  await savedLineup.getByText('Name removed.',{exact:true}).waitFor();
  assert.deepEqual(await jsonResponse(await owner.request.get(attributionUrl),200),{alias:null});
  await guestPage.reload();
  await guestPage.getByRole('heading',{name:testName,exact:true}).waitFor();
  await guestPage.locator('.compact-puzzle-meta').waitFor({state:'detached'});
  await guestPage.getByText('Name saved:',{exact:false}).waitFor();

  // Restore only durable browser cookies to model closing and reopening the browser.
  const savedSession=await owner.storageState();
  const returningOwner=await browser.newContext({
    serviceWorkers:'block',
    storageState:{
      cookies:savedSession.cookies.filter(cookie=>cookie.expires>Date.now()/1000),
      origins:[],
    },
  });
  assert.deepEqual(await jsonResponse(
    await returningOwner.request.get(new URL('/api/account/session',base).href),200),{accountId:ownerId});
  await returningOwner.close();

  // A signed-out creator must not retain access to creator metadata.
  const signout=await owner2.request.post(new URL('/api/account/auth/signout',base).href,{
    headers:{origin:base.origin},maxRedirects:0,
  });
  assert.equal(signout.status(),303);
  assert.equal((await readReport(owner2,ownerId)).status(),401);
  assert.deepEqual(await jsonResponse(
    await owner2.request.get(new URL('/api/account/session',base).href),200),{accountId:null});
  assert.equal((await owner2.request.get(new URL('/api/account/creations',base).href)).status(),401);

  assert.deepEqual(await jsonResponse(
    await owner.request.get(new URL('/api/account/session',base).href),200),{accountId:ownerId});

  // Independent DB readback: only two admitted noncreator results; owner still fixed.
  const {data:issuedRow,error:ie}=await admin.from('custom_nine_issued_challenges')
    .select('creator_account_id').eq('puzzle_id',id).single();
  assert.ifError(ie);
  assert.equal(issuedRow.creator_account_id,ownerId);
  const {data:results,error:re}=await admin.from('custom_nine_completed_results')
    .select('submission_id,summary').eq('challenge_id',id);
  assert.ifError(re);
  assert.equal(results.length,2,'Only friend and guest can have results');
  assert.deepEqual(results.map(r=>r.summary.points).sort((a,b)=>a-b),[0,11]);
  const {data:links,error:le}=await admin.from('custom_result_account_links')
    .select('submission_id,account_id').in('submission_id',results.map(row=>row.submission_id));
  assert.ifError(le);
  assert.deepEqual(links,[{submission_id:results.find(row=>row.summary.points===0).submission_id,account_id:friendId}],
    'Only the verified friend result may be linked');
  // Sign in after the guest completion and retry the existing admission.
  // Neither the guest result nor the friend's link may be reassigned.
  assert.equal(await login(guest,base,fixtureEmails.other),otherId);
  assert.deepEqual(await jsonResponse(await guest.request.post(attempt(base,id,'submit'),{
    headers:originHeader}),200),{status:'existing'});
  const {data:retriedLinks,error:rle}=await admin.from('custom_result_account_links')
    .select('submission_id,account_id').in('submission_id',results.map(row=>row.submission_id));
  assert.ifError(rle);
  assert.deepEqual(retriedLinks,links,'Later sign-in claimed a completed guest result');
  assert.equal((await guest.request.post(new URL('/api/account/auth/signout',base).href,{
    headers:originHeader,maxRedirects:0})).status(),303);
  console.log('PASS isolated Custom account ownership: bound reservation, signed-out and cross-account denial, foreign creator preview isolation, verified terminal link, guest retry remains unowned');
  const {data:attempts,error:ae}=await admin.from('custom_nine_attempt_states')
    .select('creator_seen,status').eq('challenge_id',id);
  assert.ifError(ae);
  assert.equal(attempts.length,2);
  assert.ok(attempts.every(a=>a.status==='completed'&&!a.creator_seen));

  // Guest plays first, then proves they are the creator in the SAME browser.
  // The saved submission must remain immutable, but the browser's attempt
  // becomes irrevocably noncompetitive even if they sign out again.
  const beforeCreatorRecognition = results
    .map(row => [row.submission_id, JSON.stringify(row.summary)])
    .sort(([a],[b]) => a.localeCompare(b));
  assert.equal(await login(guest,base,fixtureEmails.owner),ownerId);
  await bootstrap(guest,base,id,'creator_preview');
  assert.equal((await guest.request.post(attempt(base,id,'submit'),{
    headers:{origin:base.origin},
  })).status(),403,'Creator recognition must refuse even an already-admitted retry');
  const {data:marked,error:markError}=await admin.from('custom_nine_attempt_states')
    .select('creator_seen,status').eq('challenge_id',id);
  assert.ifError(markError);
  assert.equal(marked.length,2);
  assert.equal(marked.filter(row=>row.creator_seen===true).length,1,
    'Exactly the previously guest browser must gain sticky creator provenance');
  assert.ok(marked.every(row=>row.status==='completed'),
    'Recognizing the owner must not rewrite completed attempts');

  const signoutGuest=await guest.request.post(new URL('/api/account/auth/signout',base).href,{
    headers:{origin:base.origin},maxRedirects:0,
  });
  assert.equal(signoutGuest.status(),303);
  assert.equal(new URL(signoutGuest.headers().location,base).pathname,'/account');
  assert.equal(new URL(signoutGuest.headers().location,base).search,'',
    'Signout must succeed, not just report an account-verification outage');
  assert.deepEqual(await jsonResponse(
    await guest.request.get(new URL('/api/account/session',base).href),200),{accountId:null});
  await bootstrap(guest,base,id,'creator_preview');
  assert.equal((await guest.request.post(attempt(base,id,'submit'),{
    headers:{origin:base.origin},
  })).status(),403,'Signout must not erase stored creator exclusion');

  assert.equal((await compare(guest,true)).status(),403);
  assert.equal((await compare(guest)).status(),403);
  const afterRecognition=await jsonResponse(await compare(friend),200);
  assert.equal(afterRecognition.eligibleCount,1);
  assert.equal(afterRecognition.ownRank,1);
  assert.deepEqual(afterRecognition.buckets,[]);
  assert.ok(afterRecognition.leaderboard.every(row=>row.displayName!=='QA Guest'));

  const {data:preserved,error:preserveError}=await admin.from('custom_nine_completed_results')
    .select('submission_id,summary').eq('challenge_id',id);
  assert.ifError(preserveError);
  assert.equal(preserved.length,2,'Creator recognition must not delete saved results');
  assert.deepEqual(preserved
    .map(row => [row.submission_id, JSON.stringify(row.summary)])
    .sort(([a],[b]) => a.localeCompare(b)),
    beforeCreatorRecognition,'Creator recognition must not mutate committed score facts');
  console.log('PASS isolated QA real creator draft -> browser OTP and restoration -> immutable issuance/link copy -> cross-device My Creations/link copy -> guest correct guesses/hint/resume -> authenticated friend hints -> active/postgame comparisons -> nickname/share -> revocable credit and sticky exclusion');
  console.log('SCOPE: local Next/Chromium against QA Supabase Auth and DB; NOT live Google OAuth, Vercel ingress or physical mobile QA');
} finally {
  if(browser) await browser.close();
  if(server) server.kill('SIGTERM');
}
