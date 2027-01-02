import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseRequest, pauseAcknowledgement, comparisonAcknowledgement, isComparisonFixture, COMPARISON_SHA, COMPARISON_TARGETS, assertQaDay, sameOrigin, assertIdentity, assertCandidate, assertProtection, assertQaRole, ORIGIN, REPO, AUDIENCE, WORKFLOW } from './qa-hosted-account-guard.mjs';

const sha='a'.repeat(40),deployment='dpl_1234567890abcdefgh',cmd='/qa-account-candidate '+sha+' '+deployment;
test('accept only exact bounded command; never caller-supplied URLs or shell fragments',()=>{
  assert.deepEqual(parseRequest(cmd),{sha,deployment});
  for(const bad of [cmd+'\n',cmd+'; echo bad',cmd+' https://evil.test',cmd.replace(sha,'main'),cmd.replace(deployment,'https://example.test'),'',null]) assert.throws(()=>parseRequest(bad));
});
test('allow only canonical protected QA origin',()=>{
  assert.ok(sameOrigin(ORIGIN+'/create'));
  for(const bad of [ORIGIN+'.evil.test/create',ORIGIN.replace('https:','http:'),'https://example.test',ORIGIN.replace('https://','https://user@'),ORIGIN+':444','not-a-url']) assert.equal(sameOrigin(bad),false);
});
test('require all approved GitHub workload claims and preview audience',()=>{
  const claims={iss:'https://token.actions.githubusercontent.com',aud:AUDIENCE,repository:REPO,ref:'refs/heads/main',environment:'qa-custom-account',workflow_ref:WORKFLOW,exp:1100};
  assert.doesNotThrow(()=>assertIdentity(claims,1000));
  for(const key of Object.keys(claims)) assert.throws(()=>assertIdentity({...claims,[key]:key==='exp'?1020:'wrong'},1000));
});
test('exact branch and successful Vercel status must agree',()=>{
  const request=parseRequest(cmd),branch={commit:{sha}},status={context:'Vercel',state:'success',target_url:'https://vercel.com/kastnerjons-projects/initial-baseball-web/'+deployment.slice(4)};
  assert.doesNotThrow(()=>assertCandidate(branch,{sha,statuses:[status]},request));
  assert.throws(()=>assertCandidate({commit:{sha:'b'.repeat(40)}},{sha,statuses:[status]},request));
  assert.throws(()=>assertCandidate(branch,{sha,statuses:[{...status,state:'pending'}]},request));
  assert.throws(()=>assertCandidate(branch,{sha,statuses:[{...status,target_url:status.target_url+'other'}]},request)
  );
  assert.throws(()=>assertCandidate(branch,{sha:'b'.repeat(40),statuses:[status]},request));
});
test('workflow retains trusted main owner and credential boundaries',()=>{
  const w=readFileSync(new URL('../../../.github/workflows/qa-hosted-account-candidate.yml',import.meta.url),'utf8');
  for(const required of ["github.ref == 'refs/heads/main'","github.actor_id == '39913552'","github.triggering_actor == 'kastnerjon'","github.event.issue.number == 477","github.event.comment.author_association == 'OWNER'","environment: qa-custom-account","persist-credentials: false","group: isolated-qa-custom-account","id-token: write","secrets.QA_CUSTOM_ACCOUNT_SUPABASE_SERVICE_ROLE_KEY"]) assert.ok(w.includes(required),required);
  assert.doesNotMatch(w,/pull_request_target|\n  push:|protection-bypass|dwreeiydvwikpamlokji/);
  assert.equal(w.match(/secrets\./g)?.length,1);
  assert.match(w,/pnpm install --frozen-lockfile --ignore-scripts/);
  assert.match(w,/npm install --ignore-scripts --no-audit --no-fund/);
  assert.doesNotMatch(w,/^concurrency:/m,'Skipped issue comments must not contend for QA lock');
  assert.match(w,/^    concurrency:\n      group: isolated-qa-custom-account/m);
});

test('protection probe rejects arbitrary redirects and application JSON denial',()=>{
  assert.doesNotThrow(()=>assertProtection(302,'https://vercel.com/sso-api?url=x',null,''));
  assert.doesNotThrow(()=>assertProtection(401,null,'text/html; charset=utf-8','<title>Authentication Required</title>'));
  for(const bad of [[302,ORIGIN+'/account'],[302,'https://vercel.com.evil.test/sso-api'],[302,'https://vercel.com/other'],[401,null,'application/json','{"error":"unauthorized"}'],[200,null,'text/html','<title>Authentication Required</title>']]) assert.throws(()=>assertProtection(...bad));
});
test('reject wrong-project legacy credentials without printing their value',()=>{
  const fake=(ref,role)=>'header.'+Buffer.from(JSON.stringify({ref,role})).toString('base64url')+'.signature';
  assert.doesNotThrow(()=>assertQaRole(fake('iklbnlicgsxxhaoiscor','service_role')));
  assert.throws(()=>assertQaRole(fake('wrong-project','service_role')));
  assert.throws(()=>assertQaRole(fake('iklbnlicgsxxhaoiscor','anon')));
  assert.throws(()=>assertQaRole('x'.repeat(40)));
});

test('serialize both QA workflows without replacing pending requests',()=>{
  for(const file of ['qa-hosted-account-candidate.yml','custom-account-browser-qa.yml']){
    const workflow=readFileSync(new URL('../../../.github/workflows/'+file,import.meta.url),'utf8');
    assert.match(workflow,/group: isolated-qa-custom-account\s+cancel-in-progress: false\s+queue: max/);
  }
});

test('allow only explicit bounded readiness and gameplay commands with valid exact puzzle dates',()=>{
  const id='daily-2026-12-24-editorial-abcdef01';
  assert.deepEqual(parseRequest(cmd+' readiness '+id),{sha,deployment,mode:'readiness',lineupId:id,date:'2026-12-24'});
  for(const mode of ['gameplay','gameplay-webkit','gameplay-resilience','pause','comparison']){
    assert.deepEqual(parseRequest(cmd+' '+mode+' '+id),{sha,deployment,mode,lineupId:id,date:'2026-12-24'});
  }
  for(const suffix of [' readiness',' gameplay',' readiness https://example.test',' gameplay '+id+' extra',
    ' readiness daily-2026-02-30-editorial-abcdef01',' readiness '+id+'/../../account',' readiness '+id+'?foo=bar',' arbitrary '+id])
    assert.throws(()=>parseRequest(cmd+suffix));
  const now=new Date('2026-12-25T03:00:00Z'); // still Dec24 Pacific
  assert.doesNotThrow(()=>assertQaDay(parseRequest(cmd+' gameplay '+id),now));
  assert.throws(()=>assertQaDay(parseRequest(cmd+' readiness '+id),now));
  assert.doesNotThrow(()=>assertQaDay(parseRequest(cmd+' readiness '+id.replace('12-24','12-23')),now));
  assert.throws(()=>assertQaDay(parseRequest(cmd+' gameplay '+id.replace('12-24','12-23')),now));
});

test('accept a fresh owner-only paused alias acknowledgement for this run, attempt and exact source',()=>{
  const request=parseRequest(cmd+' pause daily-2026-12-24-editorial-abcdef01');
  const next='dpl_0987654321abcdef', at='2026-12-25T03:00:00Z';
  const body='/qa-account-paused 123 2 '+sha+' '+next;
  const comment={body,user:{id:39913552},author_association:'OWNER',created_at:at,updated_at:at};
  const check=entry=>pauseAcknowledgement(entry,request,'123','2',Date.parse(at));
  assert.deepEqual(check(comment),{...request,deployment:next});
  for(const changed of [
    {user:{id:1}}, {author_association:'MEMBER'}, {updated_at:'2026-12-25T03:01:00Z'},
    {created_at:'2026-12-25T02:59:00Z',updated_at:'2026-12-25T02:59:00Z'},
    ...[body.replace('123 2','123 1'),body.replace('123 2','124 2'),body.replace(sha,'b'.repeat(40)),
      body.replace(next,deployment),body+'\n',body+' https://example.test'].map(body=>({body})),
  ]) assert.equal(check({...comment,...changed}),null);
});

test('only the two approved same-tree fixtures can use comparison status history',()=>{
  const exact={mode:'comparison',sha:COMPARISON_SHA,deployment:COMPARISON_TARGETS.baseline};
  assert.equal(isComparisonFixture(exact),true);
  assert.equal(isComparisonFixture({...exact,deployment:COMPARISON_TARGETS.paused}),true);
  assert.equal(isComparisonFixture({...exact,deployment}),false);
  assert.equal(isComparisonFixture({...exact,sha}),false);
  assert.equal(isComparisonFixture({...exact,mode:'pause'}),false);
});

test('retired comparison builds cannot supply a historical status or acknowledge either switch',()=>{
  const retired='a356d18dcadb99860f45bd1287da154b0abd40d3';
  const old={baseline:'dpl_67xxu9erLASUD5RwFiwdqhMTSUox',paused:'dpl_FWASnSzXvhnuVMkY25j4pYr8jWuU'};
  assert.equal(COMPARISON_SHA,'f16ea053aa763e2cd6f4b00c4d7c9a51d8e05f19');
  assert.deepEqual(Object.keys(COMPARISON_TARGETS).sort(),['baseline','paused']);
  assert.notEqual(COMPARISON_TARGETS.baseline,COMPARISON_TARGETS.paused);
  const at='2026-12-31T03:00:00Z';
  const request={mode:'comparison',sha:COMPARISON_SHA,deployment};
  for(const phase of ['baseline','paused']){
    const target=COMPARISON_TARGETS[phase];
    const ack=(head,id)=>{
      const body='/qa-account-comparison-alias 456 1 '+head+' '+id+' '+phase;
      const comment={body,user:{id:39913552},author_association:'OWNER',created_at:at,updated_at:at};
      return comparisonAcknowledgement(comment,{...request,sha:head},'456','1',Date.parse(at),phase);
    };
    assert.deepEqual(ack(COMPARISON_SHA,target),{...request,deployment:target});
    assert.equal(ack(COMPARISON_SHA,COMPARISON_TARGETS[phase==='baseline'?'paused':'baseline']),null);
    for(const [head,id] of [[retired,old[phase]],[retired,target],[COMPARISON_SHA,old.baseline],[COMPARISON_SHA,old.paused]]){
      assert.equal(isComparisonFixture({...request,sha:head,deployment:id}),false);
      assert.equal(ack(head,id),null);
    }
  }
});

test('comparison alias acknowledgement is bound to owner, run, attempt and pinned phase',()=>{
  const request={mode:'comparison',sha:COMPARISON_SHA,deployment};
  const at='2026-12-25T03:00:00Z';
  const body='/qa-account-comparison-alias 123 2 '+COMPARISON_SHA+' '+COMPARISON_TARGETS.baseline+' baseline';
  const comment={body,user:{id:39913552},author_association:'OWNER',created_at:at,updated_at:at};
  const check=(entry,phase='baseline')=>comparisonAcknowledgement(entry,request,'123','2',Date.parse(at),phase);
  assert.deepEqual(check(comment),{...request,deployment:COMPARISON_TARGETS.baseline});
  assert.equal(check(comment,'paused'),null);
  for(const altered of [{user:{id:1}},{updated_at:'2026-12-25T03:00:01Z'},
    {body:body.replace('123 2','123 1')},{body:body.replace(COMPARISON_TARGETS.baseline,deployment)},{body:body+'\n'}]){
    assert.equal(check({...comment,...altered}),null);
  }
});

for (const mode of ['community','retirement']) test(mode+' checks bind the exact deployment and current Pacific date without accepting a puzzle selector',()=>{
  const command=cmd+' '+mode+' daily-2026-12-27-editorial-12345678';
  const request=parseRequest(command);
  assert.equal(request.mode,mode);
  assert.equal(isComparisonFixture({...request,sha:COMPARISON_SHA,deployment:COMPARISON_TARGETS.baseline}),false);
  assert.doesNotThrow(()=>assertQaDay(request,new Date('2026-12-27T18:00:00Z')));
  assert.throws(()=>assertQaDay(request,new Date('2026-12-28T18:00:00Z')));
  assert.throws(()=>parseRequest(command+' custom-lineup-v2-123'));
});

test('single-build sample modes require the current exact Daily and never gain comparison exceptions',()=>{
  const now=new Date('2026-12-25T03:00:00Z');
  for(const mode of ['sample-on','sample-off']){
    const command=cmd+' '+mode+' daily-2026-12-24-editorial-abcdef01';
    const r=parseRequest(command);
    assert.equal(r.mode,mode);
    assert.doesNotThrow(()=>assertQaDay(r,now));
    assert.throws(()=>assertQaDay(r,new Date('2026-12-25T08:00:00Z')));
    assert.throws(()=>parseRequest(command+' custom-lineup-v2-123'));
    assert.throws(()=>parseRequest(command.replace(mode,'sample')));
    assert.throws(()=>parseRequest(command.replace('abcdef01','*')));
    assert.equal(isComparisonFixture({...r,sha:COMPARISON_SHA,deployment:COMPARISON_TARGETS.baseline}),false);
  }
});

test('samples require a fresh owner and exact expected sync mode and revision in both games',async()=>{
  const {verifyDailySample,verifyCustomSample}=await import('./qa-hosted-sync-sample.mjs');
  const owner='synthetic',daily={accountId:owner,result:null};
  const custom={challenge_id:'custom-lineup-v2-9b2f1ecb-8df8-48dc-809e-00b8c776f07c',result_account_id:owner,result_account_bound:true,
    creator_seen:false,status:'active',revision:2,result_account_verified_revision:2};
  for(const enabled of [true,false]){
    const fresh={...daily,...enabled&&{primaryContinuityEnabled:true}};
    const saved={...fresh,...enabled&&{primaryCheckpoint:{kind:'active',revision:8}}};
    verifyDailySample(fresh,owner,enabled,false);
    verifyDailySample(saved,owner,enabled,true);
    assert.throws(()=>verifyDailySample({...saved,accountId:null},null,enabled,true));
    for(const bad of [{accountId:'foreign'},{result:{}},{primaryCheckpoint:{kind:'expired',revision:8}},
      {primaryCheckpoint:{kind:'active',revision:7}}]){
      assert.throws(()=>verifyDailySample({...saved,...bad},owner,enabled,true));
    }
    assert.throws(()=>verifyDailySample(saved,owner,!enabled,true));
    assert.throws(()=>verifyDailySample({...fresh,primaryCheckpoint:{}},owner,enabled,false));
    const row={...custom,canonical_account_attempt:enabled};
    verifyCustomSample([row],owner,enabled);
    assert.throws(()=>verifyCustomSample([{...row,result_account_id:null}],null,enabled));
    for(const bad of [{challenge_id:'other'},{result_account_id:'foreign'},{result_account_bound:false},
      {result_account_verified_revision:1},{revision:3},{creator_seen:true},{status:'completed'},
      {canonical_account_attempt:!enabled}]){
      assert.throws(()=>verifyCustomSample([{...row,...bad}],owner,enabled));
    }
    for(const rows of [[],[row,row],null])assert.throws(()=>verifyCustomSample(rows,owner,enabled));
  }
});

test('sync sample separates first actions, preserves raw timings, rejects partial or invalid data',async()=>{
  const {sampleTimings}=await import('./qa-hosted-sync-sample.mjs');
  const actual=sampleTimings([[10,40,30],[20,50,90]],3);
  assert.deepEqual(actual.first,{n:2,p50:10,p95:20,ms:[10,20]});
  assert.deepEqual(actual.later,{n:4,p50:40,p95:90,ms:[40,30,50,90]});
  for(const bad of [[[1,2]],[[1,2],[1]],[[1,2],[1,-1]],[[1,2],[1,NaN]]]){
    assert.throws(()=>sampleTimings(bad,2));
  }
});

test('only exactly one confirmed POST per at-bat is accepted and listeners are released on failure',async()=>{
  const {measure}=await import('./qa-hosted-sync-sample.mjs');
  const {EventEmitter}=await import('node:events');
  const path='/api/daily/resolve';
  for(const scenario of ['pass','duplicate','failure','wrong outcome']){
    const page=new EventEmitter();
    const post={url:()=>ORIGIN+path,method:()=>'POST'};
    const response={url:post.url,request:()=>post,status:()=>scenario==='failure'?503:200,
      json:async()=>({result:{kind:'strikeout',outcome:scenario==='wrong outcome'?'1B':'K'}})};
    const button={isVisible:async()=>true,isEnabled:async()=>true,click:async()=>{},waitFor:async()=>{}};
    page.locator=()=>button;
    page.getByRole=(_,opts)=>opts.name!=='Yes, give up'?button:{click:async()=>{
      page.emit('request',{...post,url:()=>ORIGIN+'/other'});
      page.emit('request',post);
      if(scenario==='duplicate')page.emit('request',post);
      page.emit('response',response);
    }};
    page.waitForResponse=async predicate=>{assert.ok(predicate(response));return response;};
    const run=measure(page,path,3,async test=>assert.ok(await test()));
    if(scenario==='pass')assert.equal((await run).length,2);
    else await assert.rejects(run);
    assert.deepEqual(page.eventNames(),[]);
  }
});

test('a failed confirmation still handles the later response rejection without recording a timing',async()=>{
  const {resolved}=await import('./qa-hosted-gameplay.mjs');
  for(const guess of [false,true]){
    const samples=[];
    let closePage;
    const page={
      waitForResponse:()=>new Promise((_,reject)=>{closePage=reject;}),
      getByRole:(_,opts)=>({click:async()=>{
        if(opts.name==='Give up')return;
        assert.equal(opts.name,guess?'Submit Guess':'Yes, give up');
        assert.equal(typeof closePage,'function');
        throw new Error('confirmation failed');
      }}),
    };
    await assert.rejects(resolved(page,'/api/daily/resolve',samples,guess),/confirmation failed/);
    // A page close can reject Playwright's pending wait after the caller has
    // already caught the click failure. node:test fails on an unhandled rejection.
    closePage(new Error('delayed response failure'));
    await new Promise(done=>setImmediate(done));
    assert.deepEqual(samples,[]);
  }
});

test('the optional second ID belongs exclusively to Today and cannot carry a URL, arbitrary ID or earlier day',()=>{
  const primary='daily-2027-01-04-editorial-abcdef12';
  const named='daily-ed-v1-123e4567-e89b-42d3-a456-426614174000';
  const pair=cmd+' today-pair '+primary+' '+named;
  const request=parseRequest(pair);
  assert.deepEqual(request,{sha,deployment,mode:'today-pair',date:'2027-01-04',lineupId:primary,namedId:named});
  for(const invalid of [cmd+' today-pair '+primary,pair+' ',pair+'\n',pair+'?date=2027-01-04',
    pair.replace('today-pair','gameplay'),pair.replace('today-pair','readiness'),pair.replace('today-pair','community'),
    pair.replace(named,'https://example.test'),pair.replace(named,primary),pair.replace('-42d3','-12d3'),
    pair.replace('-a456','-2456'),pair.replace(primary,named),pair.replace('01-04','02-29')])
    assert.throws(()=>parseRequest(invalid));
  assert.throws(()=>assertQaDay(request,new Date('2027-01-04T07:59:59Z')));
  assertQaDay(request,new Date('2027-01-04T08:00:00Z'));
  assert.throws(()=>assertQaDay(request,new Date('2027-01-05T08:00:00Z')));
});

test('Today exercises only an already public exact pair on the isolated current day',async()=>{
  const {admitTodayPair,publicationFields}=await import('./qa-hosted-today-pair.mjs');
  const now=new Date('2027-01-04T18:00:00Z'),date='2027-01-04';
  const request=parseRequest(cmd+' today-pair daily-2027-01-04-editorial-abcdef12 daily-ed-v1-123e4567-e89b-42d3-a456-426614174000');
  const primary={puzzleId:request.lineupId,puzzleDate:date,puzzleNumber:253,title:'All Eras',kind:'primary'};
  const named={...primary,puzzleId:request.namedId,title:'QA Today',kind:'ranked'};
  const row={puzzle_id:named.puzzleId,puzzle_date:date,puzzle_number:253,edition_number:2,edition_key:'qa-today',
    title:'QA Today',competition_mode:'ranked',schema_version:1,ruleset_version:'points-v4'};
  assert.deepEqual(publicationFields.split(',').sort(),Object.keys(row).sort());
  const feed={date,rows:[primary,{...named,href:'https://example.test'}]};
  const pair=admitTodayPair(request,feed,row,now);
  assert.deepEqual(pair,{primary:{...primary,href:'/daily/main/'+date},
    named:{...named,href:'/daily/editions/'+named.puzzleId+'?date='+date}});
  for(const rows of [[],[primary],[primary,named,named],[named,primary],[primary,primary],
    [{...primary,puzzleId:named.puzzleId},named],[{...primary,puzzleNumber:252},named],
    [primary,{...named,kind:'practice'}],[primary,{...named,puzzleDate:'2027-01-03'}],
    [primary,{...named,puzzleId:named.puzzleId.slice(0,-1)+'1'}],[primary,{...named,title:'Private'}]])
    assert.throws(()=>admitTodayPair(request,{date,rows},row,now));
  for(const delta of [{puzzle_id:primary.puzzleId},{puzzle_date:'2027-01-05'},{puzzle_number:252},
    {edition_number:1},{edition_key:'other'},{ruleset_version:'classic'},{schema_version:2},
    {title:'Modern'},{competition_mode:'legacy-practice'}])
    assert.throws(()=>admitTodayPair(request,feed,{...row,...delta},now));
  assert.throws(()=>admitTodayPair(request,{...feed,date:'2027-01-05'},row,now));
  assert.throws(()=>admitTodayPair(request,feed,row,new Date('2027-01-05T08:00:00Z')));
});

test('the paired journey rejects interchangeable scores, stale attempts and swapped shares',async()=>{
  const {verifyNamedScorecard,verifyTodayShare,runTodayJourney}=await import('./qa-hosted-today-journey.mjs');
  const puzzleDate='2027-01-04',puzzleNumber=253;
  const primary={puzzleDate,puzzleNumber,puzzleId:'daily-2027-01-04-editorial-abcdef12',kind:'primary',title:'All Eras'};
  const id='daily-ed-v1-123e4567-e89b-42d3-a456-426614174000';
  const named={puzzleDate,puzzleNumber,puzzleId:id,kind:'ranked',title:'QA Today',href:'/daily/editions/'+id+'?date='+puzzleDate};
  const facts=Array.from({length:9},(_,index)=>({pitchNumber:index+1,outcome:'K',resolution:'give_up',
    wrongGuesses:0,hintsRevealed:index===0?2:0}));
  const base={puzzle:{id,puzzleDate,puzzleNumber},rulesetVersion:'points-v4',status:'active'};
  for(const revision of [0,1]){
    const card={...base,revision,atBats:facts.slice(0,revision),hintBundle:{pitchNumber:revision+1,revealedCount:0}};
    verifyNamedScorecard(card,named,revision);
    assert.throws(()=>verifyNamedScorecard({...card,revision:revision+1},named,revision));
    assert.throws(()=>verifyNamedScorecard({...card,hintBundle:{pitchNumber:3,revealedCount:0}},named,revision));
  }
  const final={...base,status:'completed',revision:9,atBats:facts,summary:{points:0,strikeouts:9}};
  verifyNamedScorecard(final,named,9);
  for(const delta of [{puzzle:{...base.puzzle,id:primary.puzzleId}},{puzzle:{...base.puzzle,puzzleNumber:252}},
    {puzzle:{...base.puzzle,puzzleDate:'2027-01-03'}},{status:'active'},{revision:8},{rulesetVersion:'classic'},
    {atBats:[{...facts[0],hintsRevealed:1},...facts.slice(1)]},{summary:{points:1,strikeouts:9}}])
    assert.throws(()=>verifyNamedScorecard({...final,...delta},named,9));
  const card=[named.title+' · Jan 4, 2027','by Initial Baseball','','0 PTS','','   SCORE   AVG   Percentile',
    ...Array(9).fill('AB:    0   —   —'),'',ORIGIN+named.href].join('\n');
  verifyTodayShare(card,named);
  const original=card.replace('QA Today','All Eras').replace(named.href,'/archive/original/'+puzzleDate+'/'+primary.puzzleId);
  verifyTodayShare(original,primary);
  for(const bad of [original,card+'?x=1',card.replace(id,primary.puzzleId),card.replace(ORIGIN,'https://example.test'),
    card.replace('Jan 4','Jan 5'),card.replace('0 PTS','1 PTS'),card.replace('AB:    0','AB:    1')])
    assert.throws(()=>verifyTodayShare(bad,named));
  const pair={primary,named},request={mode:'today-pair',lineupId:primary.puzzleId,namedId:id,date:puzzleDate};
  await assert.rejects(runTodayJourney({pair,request,gameEmails:{player:'same',other:'same'}}),/Unexpected Today pair/);
});
