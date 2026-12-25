import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runReadiness,gameplayStageReporter,dismissFirstDailyTutorial} from './qa-hosted-gameplay.mjs';
import {ORIGIN} from './qa-hosted-account-guard.mjs';

test('readiness uses exact protected GET, refuses generic HTML and requires real main markers',async t=>{
  const request={mode:'readiness',date:'2026-12-10',lineupId:'daily-2026-12-10-editorial-abcdef01',sha:'a'.repeat(40),deployment:'dpl_test0123456789'};
  const attrs={'data-featured-admission':'original-primary','data-featured-puzzle-id':request.lineupId,
    'data-featured-puzzle-date':request.date,'data-featured-play-mode':'original'};
  let status=200,type='text/html',matches=1,observed=attrs,closed=0,routes=0,bindingCalls=0;
  const headers=async()=>({'x-vercel-trusted-oidc-idp-token':'fixture-not-a-real-credential'});
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(url,ORIGIN+'/archive/original/'+request.date+'/'+request.lineupId);
    assert.equal(init.redirect,'manual');assert.deepEqual(init.headers,await headers());
    return {status,headers:new Headers({'content-type':type}),text:async()=>'<main></main>'};
  });
  const browser={newContext:async opts=>{
    assert.equal(opts.javaScriptEnabled,false);assert.equal(opts.serviceWorkers,'block');
    return {route:async(pattern,handler)=>{assert.equal(pattern,'**/*');await handler({abort:async()=>routes++});},
      newPage:async()=>({setContent:async(html)=>assert.equal(html,'<main></main>'),
        locator:selector=>{assert.equal(selector,'main');return {count:async()=>matches,getAttribute:async key=>observed[key]};}}),
      close:async()=>closed++};
  }};
  const args={request,browser,headers,binding:async()=>bindingCalls++};
  t.mock.method(console,'log',()=>{});
  await runReadiness(args);
  assert.equal(bindingCalls,2);assert.equal(closed,1);assert.equal(routes,1);
  observed={...attrs,'data-featured-play-mode':'practice'};await assert.rejects(runReadiness(args));
  observed=attrs;matches=0;await assert.rejects(runReadiness(args));
  matches=2;await assert.rejects(runReadiness(args));
  assert.equal(closed,4);
  status=302;await assert.rejects(runReadiness(args));
  status=200;type='application/json';await assert.rejects(runReadiness(args));
  assert.equal(closed,4);
});


test('gameplay diagnostic reporter emits only fixed stage labels and leaves failure redaction intact',()=>{
  const stages=[],logs=[];
  const report=gameplayStageReporter(x=>stages.push(x),x=>logs.push(x));
  for(const label of ['Daily first device active scorecard and controls','Daily local hint button','Daily local hint rendering','Daily first confirmed give up and reveal'])report(label);
  assert.equal(stages.length,4);assert.deepEqual(logs,stages.map(x=>'HOSTED gameplay step: '+x));
});

test('fresh Daily tutorial is dismissed through the real accessible control and must close',async()=>{
  const actions=[];
  const dialog={
    waitFor:async opts=>actions.push(['wait',opts]),
    getByRole:(role,opts)=>{actions.push(['role',role,opts]);return {click:async options=>actions.push(['click',options])};}
  };
  await dismissFirstDailyTutorial({locator:selector=>{actions.push(['locator',selector]);return dialog;}});
  assert.deepEqual(actions,[
    ['locator','dialog.daily-how-to-dialog[open]'],
    ['wait',{state:'visible',timeout:15000}],
    ['role','button',{name:'Got it',exact:true}],
    ['click',{timeout:12000}],
    ['wait',{state:'hidden',timeout:12000}],
  ]);
  await assert.rejects(dismissFirstDailyTutorial({locator:()=>({...dialog,waitFor:async opts=>{if(opts.state==='hidden')throw Error('still open');}})}));
});
