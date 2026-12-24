// Trusted-main runner. Never execute candidate checkout or pass the QA admin key to a browser.
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { setTimeout as delay } from 'node:timers/promises';
import { REPO, BRANCH, ORIGIN, QA_DB, AUDIENCE, parseRequest, sameOrigin, assertIdentity, assertCandidate } from './qa-hosted-account-guard.mjs';

const request=parseRequest(process.env.QA_REQUEST);
const ownerEmail='qa-robot-owner-initial-baseball@example.com';
const otherEmail='qa-robot-other-initial-baseball@example.com';
const title='QA hosted draft '+Date.now().toString(36);
const key='initial-baseball-custom-creator-draft-v1';
let browser,stage='preflight',cachedToken,tokenPromise;
const role=process.env.QA_SERVICE_ROLE;
assert.ok(typeof role==='string' && role.length>32,'Dedicated isolated QA credential required');
const admin=createClient(QA_DB,role,{auth:{persistSession:false,autoRefreshToken:false}});
const browserEnv={PATH:process.env.PATH,HOME:process.env.HOME,LANG:'C.UTF-8'};

async function github(path){
  const r=await fetch('https://api.github.com/repos/'+REPO+path,{headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(15000)});
  assert.equal(r.status,200,'GitHub binding read failed');
  return r.json();
}
async function binding(){
  const [branch,status]=await Promise.all([github('/branches/'+encodeURIComponent(BRANCH)),github('/commits/'+request.sha+'/status')]);
  assertCandidate(branch,status,request);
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
async function context(){
  const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  await c.route('**/*',async route=>{
    try{await forward(route);}catch{await route.abort().catch(()=>{});}
  });
  return c;
}
async function call(c,path,account,opts={}){
  const url=new URL(path,ORIGIN);assert.ok(sameOrigin(url.href));
  const {method='GET',data,form}=opts;
  return c.request.fetch(url.href,{method,...(data?{data}:{}),...(form?{form}:{}),
    headers:await headers({...account&&{'x-expected-account-id':account},...method==='POST'&&{origin:ORIGIN}}),maxRedirects:0,timeout:20000});
}
async function json(c,path,account,status=200,opts={}){
  const r=await call(c,path,account,opts);try{assert.equal(r.status(),status,'Unexpected HTTP status');return await r.json();}finally{await r.dispose();}
}
async function navigate(p,path){
  const url=new URL(path,ORIGIN);assert.ok(sameOrigin(url.href));
  const r=await p.goto(url.href,{waitUntil:'domcontentloaded',timeout:25000});assert.equal(r.status(),200,'QA page unavailable');
}
const field=p=>p.getByLabel('Lineup name',{exact:true});
async function wait(check){for(let i=0;i<100;i++){if(await check())return;await delay(150);}throw Error('Condition did not settle');}
async function open(p,path='/create'){await navigate(p,path);await field(p).waitFor({timeout:25000});await wait(()=>field(p).isEnabled());}
const rows=p=>p.evaluate(k=>Object.keys(localStorage).filter(x=>x.startsWith(k+':guest-v3:')).map(x=>{const v=JSON.parse(localStorage.getItem(x));return {id:v.id,title:v.payload.title};}),key);
const intent=p=>p.evaluate(k=>JSON.parse(sessionStorage.getItem(k+':guest-intent-v3')||'null')?.payload?.title,key);
const list=async(c,id)=>(await json(c,'/api/account/drafts',id)).drafts;
const draft=(c,id,d)=>json(c,'/api/account/drafts?id='+encodeURIComponent(d),id);
async function login(c,email,page){
  assert.ok([ownerEmail,otherEmail].includes(email),'Only dedicated synthetic accounts');
  const {data,error}=await admin.auth.admin.generateLink({type:'magiclink',email});
  assert.ok(!error && /^\d{6}$/.test(data?.properties?.email_otp??''),'Synthetic OTP generation failed');
  const otp=data.properties.email_otp;
  if(page){
    const form=page.locator('form[action="/api/account/auth/verify"]');
    try{
      await form.getByLabel('Email',{exact:true}).fill(email);
      await form.getByLabel('Six-digit code').fill(otp);
      const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/account/auth/verify'&&r.request().method()==='POST'),form.getByRole('button',{name:'Verify code'}).click()]);
      assert.equal(response.status(),303);
      await page.getByLabel('Player profile').waitFor({timeout:25000});
    }catch{throw Error('Browser verification did not complete');}
  }else{
    const response=await call(c,'/api/account/auth/verify',null,{method:'POST',form:{email,token:otp}});
    try{assert.equal(response.status(),303);assert.equal(response.headers().location,ORIGIN+'/account');}finally{await response.dispose();}
  }
  const session=await json(c,'/api/account/session');
  assert.ok(session.accountId===data.user.id,'App must verify the exact isolated QA identity');
  return session.accountId;
}

try{
  await binding();
  const unauth=await fetch(ORIGIN+'/account',{redirect:'manual',signal:AbortSignal.timeout(15000)});
  assert.ok([302,401,403,307].includes(unauth.status),'QA hosting protection not proven');
  const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE);
  browser=await chromium.launch({headless:true,env:browserEnv});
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
  await stale.getByText('Your draft could not be synced.',{exact:false}).waitFor({timeout:25000});
  assert.equal(writes,0,'Stale implicit selection must not send a write');
  assert.ok(!(await list(a,id)).some(x=>x.id===d));
  console.log('PASS hosted stale implicit import rejected before write');
  stage='explicit recovery';
  await navigate(stale,'/account/creations');
  await stale.getByRole('button',{name:/^Drafts/}).click();
  const row=stale.getByRole('listitem').filter({has:stale.getByText(title+' current',{exact:true})});
  await row.getByRole('link',{name:'Import guest draft'}).click();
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
  let committed=false;
  await p2.route(ORIGIN+'/api/custom-lineup/create',async route=>{
    try{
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
  const receipt=await json(b,'/api/custom-lineup/create',id,201,{method:'POST',data:{draftId:d,draftRevision:saved.revision}});
  assert.equal(receipt.puzzleId,'custom-lineup-v2-'+d);
  assert.ok(!(await list(b,id)).some(x=>x.id===d));
  console.log('PASS immutable issuance and exact receipt retry after lost reply');
  stage='ordinary adoption and cleanup';
  const e=await context(),q=await e.newPage();await open(q);await field(q).fill(title+' implicit');
  await wait(async()=>await intent(q)===title+' implicit');const d2=(await rows(q))[0].id;
  await navigate(q,'/account');assert.equal(await login(e,ownerEmail,q),id);
  await wait(async()=>(await list(e,id)).some(x=>x.id===d2));
  const imported=await draft(e,id,d2);assert.equal(imported.payload.title,title+' implicit');
  await wait(async()=> (await rows(q)).length===0);
  await json(e,'/api/account/drafts',id,200,{method:'POST',data:{action:'discard',id:d2,revision:imported.revision}});
  console.log('PASS ordinary implicit adoption and synthetic draft discard');
  stage='postflight';await binding();
  console.log('PASS hosted account candidate '+request.sha+' '+request.deployment+'; operator must confirm unchanged Vercel alias and binding');
}catch{
  // Do not emit error objects, Playwright call logs, headers, cookies, OTPs or page HTML.
  console.error('FAIL hosted account candidate at '+stage);
  process.exitCode=1;
}finally{if(browser)await browser.close();}
