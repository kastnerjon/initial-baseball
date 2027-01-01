// Trusted main only. The request never accepts a Custom ID, account or URL.
// Use the verified, just-issued fixture and leave the immutable receipts intact.
import assert from 'node:assert/strict';
import { ORIGIN, assertQaDay } from './qa-hosted-account-guard.mjs';
import { active, attempt, customPath, gameResponse, gameplayStageReporter, issueGameplayFixture,
  next, resolved, sameAttempt, snapshot, statePath, visibleResume, waitForCompletedContext } from './qa-hosted-gameplay.mjs';

const report='/api/account/creator-report';
const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
const receipt=async r=>r.status()===200&&(await r.json())?.deleted===true;

export async function runRetirement({request,context,login,gameEmails,json,navigate,headers,binding,wait,open,admin,setStage}){
  assert.equal(request.mode,'retirement');
  assertQaDay(request);await binding();
  const stage=gameplayStageReporter(setStage);
  stage('New synthetic identities and exact creator-owned issue');
  const creator=await context(),desktop=await context(true),mobile=await context(),other=await context();
  const guest=await context(),fresh=await context();
  const issuer=await login(creator,gameEmails.creator),owner=await login(desktop,gameEmails.player);
  assert.equal(await login(mobile,gameEmails.player),owner);
  const foreign=await login(other,gameEmails.other);
  assert.equal(new Set([issuer,owner,foreign]).size,3);
  const id=await issueGameplayFixture({creator,issuer,open,admin});
  const path=customPath(id),boot=attempt(id,'bootstrap'),resolve=attempt(id,'resolve');
  const post={method:'POST',localHints:true};
  const listed=async()=> (await json(fresh,'/api/community',null)).items.some(row=>row.puzzleId===id);
  const owned=async()=> (await json(creator,'/api/account/creations',issuer)).creations.some(row=>row.puzzleId===id);
  const read=c=>json(c,statePath(id),owner);
  assert.ok(await owned());
  await json(creator,'/api/account/profile',issuer,200,{method:'POST',data:{alias:'QA Creator',showAnonymous:false}});
  const page=await creator.newPage(),privatePath='/account/creations/'+id;
  await navigate(page,privatePath);
  await button(page,/^Manage /).click();
  const title=await page.locator('main h1').innerText();
  assert.ok(title.startsWith('QA gameplay '));
  const dialog=page.getByRole('dialog'),remove=button(page,'Delete lineup');
  const confirm=button(dialog,'Delete lineup');
  try{
    stage('Mobile publication, Unlist, guest revision zero and republish');
    await button(page,'Publish now').click();await button(page,'Unlist').waitFor();
    assert.ok(await listed());
    await button(page,'Unlist').click();await button(page,'Publish now').waitFor();
    assert.ok(!await listed());
    const status=await json(creator,'/api/community',issuer,200,{method:'POST',data:{action:'status',puzzleId:id}});
    assert.ok(status.state==='unlisted'&&status.title===title);
    assert.equal((await json(guest,boot,'guest',200,post)).attemptMode,'reserved');
    await button(page,'Publish now').click();await button(page,'Unlist').waitFor();
    assert.ok(await listed());
    stage('Pre-existing account game and private report isolation');
    const x=await desktop.newPage();
    await navigate(x,path);await active(x,1,3,wait);
    await resolved(x,resolve,[]);await next(x).click();await active(x,2,3,wait);
    const before=snapshot(await read(desktop),owner,'customCheckpoint');
    const wrong=await other.newPage();await navigate(wrong,privatePath);
    await wrong.getByText(/Lineup unavailable/).waitFor();
    assert.equal(await button(wrong,/^Manage/).count(),0);
    stage('Change accounts with a confirmation already open');
    assert.equal(await login(other,gameEmails.creator),issuer);
    await navigate(wrong,privatePath);
    await button(wrong,/^Manage /).click();await button(wrong,'Unlist').waitFor();
    await button(wrong,'Delete lineup').click();
    const stale=wrong.getByRole('dialog');await stale.waitFor();
    assert.equal(await login(other,gameEmails.other),foreign);
    const [denied]=await Promise.all([gameResponse(wrong,report),button(stale,'Delete lineup').click()]);
    assert.equal(denied.status(),409);
    await wrong.getByText(/Lineup unavailable/).waitFor();
    assert.ok(await owned()&&await listed());
    stage('Named confirmation, Cancel and focus return');
    await remove.click();await dialog.waitFor();
    assert.ok((await dialog.locator('strong').innerText())===title);
    const cancel=button(dialog,'Cancel');
    assert.ok(await cancel.evaluate(el=>el===document.activeElement));
    await cancel.click();
    assert.ok(await remove.evaluate(el=>el===document.activeElement));
    assert.ok(await owned()&&await listed());
    await binding();assertQaDay(request);
    stage('Drop one committed retirement response and retry through the dialog');
    await remove.click();
    let committed=false;
    await page.route(ORIGIN+report,async route=>{
      const req=route.request();
      try{
        if(req.method()!=='POST'||req.headers()['x-creator-lineup']!==id||req.headers()['x-creator-action']!=='delete')return;
        const r=await route.fetch({headers:await headers(req.headers()),maxRedirects:0,timeout:20000});
        try{committed=await receipt(r);}finally{await r.dispose();}
      }catch{/* Only fixed labels are logged. */}
      finally{await route.abort().catch(()=>{});}
    },{times:1});
    await confirm.click();await wait(()=>committed);
    const [retry]=await Promise.all([gameResponse(page,report),button(dialog,'Retry deletion').click()]);
    assert.ok(await receipt(retry));
    await page.getByText(/Lineup deleted/).waitFor();
    assert.equal(await button(page,'Share').count(),0);
    stage('Reject publication from the previous unlisted revision');
    await json(creator,'/api/community',issuer,409,{method:'POST',data:{
      puzzleId:id,action:'publish',revision:status.revision,title,creator:status.creator,
    }});
    assert.ok(!await listed()&&!await owned());
    await navigate(page,privatePath);await page.getByText(/Lineup unavailable/).waitFor();
    stage('New guest, signed-in stranger and creator preview closed');
    for(const [c,who] of [[fresh,'guest'],[other,foreign],[creator,issuer]]){
      assert.deepEqual(await json(c,boot,who,410,post),{error:'lineup_retired'});
    }
    const link=await fresh.newPage();await navigate(link,path);
    await link.getByRole('heading',{name:'Lineup unavailable'}).waitFor();
    assert.equal(await link.getByRole('link',{name:'Explore other lineups'}).getAttribute('href'),'/archive');
    assert.equal(await link.getByRole('link',{name:'Sign in',exact:true}).getAttribute('href'),'/account');
    stage('Old guest credential and second-device account Resume after retirement');
    assert.equal((await json(guest,boot,'guest',200,post)).attemptMode,'reserved');
    const y=await mobile.newPage();await navigate(y,'/results');
    await (await visibleResume(y,path,3)).click();await active(y,2,3,wait);
    sameAttempt(before,snapshot(await read(mobile),owner,'customCheckpoint'),before.revision);
    stage('Complete on mobile and reopen same scorecard on desktop');
    await resolved(y,resolve,[]);await next(y).click();await active(y,3,3,wait);
    await resolved(y,resolve,[]);await next(y).click();
    const {result}=await waitForCompletedContext(wait,()=>read(mobile));
    assert.ok(result.atBats.length===3&&result.points===0);
    await navigate(x,path);await x.getByRole('region',{name:'Summary',exact:true}).waitFor();
    assert.deepEqual((await read(desktop)).result,result);
    const ledger=await admin.from('custom_nine_attempt_states').select('attempt_id,status,revision')
      .eq('challenge_id',id);
    assert.ok(!ledger.error&&ledger.data.length===2&&ledger.data.some(row=>row.status==='active'&&row.revision===0)
      &&ledger.data.some(row=>row.attempt_id===before.attemptId&&row.status==='completed'));
    console.log('PASS isolated creator retirement, retry, old links, preserved guest and cross-device result');
  }finally{
    // If acceptance stopped before retirement, withdraw only this run's listing.
    if(await listed()){
      await binding();assertQaDay(request);
      const cmd={puzzleId:id,action:'status'};
      const status=await json(creator,'/api/community',issuer,200,{method:'POST',data:cmd});
      if(status.state==='public'&&status.title===title)
        await json(creator,'/api/community',issuer,200,{method:'POST',data:{...cmd,action:'unlist',revision:status.revision}});
    }
  }
}
