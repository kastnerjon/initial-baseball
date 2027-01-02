import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runReadiness,gameplayStageReporter,dismissFirstDailyTutorial,waitForCompletedContext,verifyProgressList} from './qa-hosted-gameplay.mjs';
import {ORIGIN} from './qa-hosted-account-guard.mjs';

test('guest Discover checks the real ranked GET, selected tab, rank order and current first page',async()=>{
  const {checkDiscoverLanding}=await import('./qa-hosted-gameplay.mjs');
  const path='/api/community?view=ranked';
  const items=[{rank:1,plays:2,href:'/test-private'},{rank:2,plays:1,creator:'test-private',puzzleId:'custom',atBats:3}];
  async function run({off=false,recent=false,kind=recent?'recent':'hot',code=200,
    tabs=off?['All','Official','Community']:['Hot','Official','Community','All'],
    current=off?'/archive':'/archive?tab=hot',denied={error:'unavailable'},reads=off?0:1,
    updated=!recent,label=recent?'Recent lineups':'Last 24 hours',times=[],firstKind='hot',
    data=recent?items.map(i=>({...i,rank:null,plays:null})):items,cache='private, no-store',
    firstCode=code,firstCache=cache,
    rows=[{href:'/test-private',badge:recent?'9':'#1'},{href:'/custom/custom',badge:recent?'3':'#2'}]}={}){
    let closed=false,observe;
    const locator=selector=>({
      locator,waitFor:async()=>{},getAttribute:async()=>current,allTextContents:async()=>tabs,
      count:async()=>selector==='a'?tabs.length:Number(updated),
      isVisible:async()=>true,innerText:async()=>selector.endsWith('small')?'Updated hourly':label,
      evaluateAll:async()=>rows,
    });
    const page={locator,getByRole:()=>({locator}),on:(event,handler)=>{assert.equal(event,'response');observe=handler;}};
    const guest={newPage:async()=>page,close:async()=>{closed=true;}};
    try{
      return await checkDiscoverLanding({context:async()=>guest,navigate:async(p,url)=>{
        assert.equal(p,page);assert.equal(url,'/archive');
        for(let i=0;i<reads;i++){
          const first=reads>1&&i===0;
          observe({request:()=>({method:()=>'GET',timing:()=>({startTime:times[i]??10000+i})}),url:()=>ORIGIN+path,
            status:()=>first?firstCode:code,headers:()=>({'cache-control':first?firstCache:cache}),
            json:async()=>first?{kind:firstKind,items}:{kind,items:data}});
        }
      },json:async(c,url,owner,status)=>{
        assert.equal(c,guest);assert.equal(url,path);assert.equal(owner,null);assert.equal(status,404);return denied;
      }});
    }finally{assert.equal(closed,true);}
  }
  assert.equal(await run(),'Hot ranking');
  assert.equal(await run({recent:true}),'Recent fallback');
  assert.equal(await run({off:true}),'ranked disabled');
  const hour={reads:2,times:[3599800,3600160]},grace={reads:2,times:[299900,300040]};
  assert.equal(await run({...hour,recent:true}),'Recent fallback');
  assert.equal(await run({...hour,firstKind:'recent'}),'Hot ranking');
  assert.equal(await run({...grace,recent:true}),'Recent fallback');
  for(const bad of [{code:404},{code:503},{cache:'public'},{reads:0},{reads:2},{kind:'invalid'},
    {...hour,reads:3},{...hour,firstCache:'public'},{...hour,cache:'public'},{...hour,code:503},{...hour,firstCode:503},
    {...hour,times:[3600010,3599990]},{...hour,times:[-1,1]},{...hour,times:[300,3600010]},
    {...grace,firstKind:'recent'},{...grace,times:[300002,300006]},{...hour,kind:'recent'},
    {data:[items[0]]},{data:items.slice().reverse()},{rows:[]},{current:'/archive?tab=official'},
    {recent:true,updated:true},{recent:true,data:items},{label:'test-private'},
    {rows:[{href:'/wrong',badge:'#1'},{href:'/custom/custom',badge:'#2'}]},
    {rows:[{href:'/test-private',badge:'#2'},{href:'/custom/custom',badge:'#2'}]},
    {off:true,denied:{error:'other'}},{off:true,denied:{error:'unavailable',items}},{off:true,tabs:['All']},{off:true,reads:1}]){
    await assert.rejects(run(bad),e=>e.code==='ERR_ASSERTION'&&!/test-private/.test(e.message));
  }
});

test('a progress check requires the verified owner and exact saved row without private data',()=>{
  const accountId='test-owner', expected={id:'test-game',date:null,at:2,total:3};
  const row={...expected,state:'active',title:'Test'};
  verifyProgressList({accountId,active:[]},accountId);
  verifyProgressList({accountId,active:[row]},accountId,expected);
  for(const active of [undefined,null,[],[row,row],[{...row,at:1}],[{...row,id:'other'}],
    [{...row,date:'2026-12-10'}],[{...row,state:'complete'}],[{...row,credential:'private-value'}]]){
    assert.throws(()=>verifyProgressList({accountId,active},accountId,expected),
      e=>e.code==='ERR_ASSERTION'&&!e.message.includes('private-value'));
  }
  assert.throws(()=>verifyProgressList({accountId,active:[row]},'other',expected));
  assert.throws(()=>verifyProgressList({accountId,active:[row]},accountId));
});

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

test('precommit interruption aborts without sending the Daily action upstream',async()=>{
  const {abortBeforeAdmission}=await import('./qa-hosted-gameplay-interruption.mjs');
  let handler,aborts=0;
  const page={
    route:async (url,fn,options)=>{assert.equal(url,ORIGIN+'/api/daily/resolve');assert.deepEqual(options,{times:1});handler=fn;},
    getByRole:(_role,{name})=>({click:async()=>{
      if(name==='Yes, give up')await handler({abort:async()=>{aborts++;}});
    }}),
  };
  await abortBeforeAdmission(page,check=>assert.equal(check(),true));
  assert.equal(aborts,1);
});

test('Custom lost acknowledgement is counted only after an upstream terminal commit',async()=>{
  const {dropCustomTerminalResponse}=await import('./qa-hosted-gameplay-interruption.mjs');
  const path='/api/custom-lineup/challenges/test/attempt/resolve';
  for(const completed of [true,false]){
    let handler,aborts=0,forwards=0,disposals=0;
    const page={
      route:async (url,fn,options)=>{assert.equal(url,ORIGIN+path);assert.deepEqual(options,{times:1});handler=fn;},
      getByRole:(_role,{name})=>({click:async()=>{
        if(name==='Yes, give up')await handler({
          request:()=>({headers:()=>({origin:ORIGIN})}),
          fetch:async options=>{
            assert.equal(options.maxRedirects,0);
            assert.deepEqual(options.headers,{origin:ORIGIN,'oidc-placeholder':'test'});
            forwards++;
            return {status:()=>200,json:async()=>({kind:'terminal',completed,hintBundle:null}),dispose:async()=>{disposals++;}};
          },
          abort:async()=>{aborts++;},
        });
      }}),
    };
    await dropCustomTerminalResponse(page,path,async headers=>({...headers,'oidc-placeholder':'test'}),check=>assert.equal(check(),completed));
    assert.deepEqual({forwards,disposals,aborts},{forwards:1,disposals:1,aborts:1});
  }
});

test('matched latency summaries preserve sample count and use nearest-rank percentiles',async()=>{
  const {summarizeTimings}=await import('./qa-hosted-account-comparison.mjs');
  assert.deepEqual(summarizeTimings([300,900,500,200,400]),{n:5,p50:400,p95:900});
  assert.throws(()=>summarizeTimings([]));
  assert.throws(()=>summarizeTimings([200,NaN]));
});

test('completion polling uses each device’s first successful read without a duplicate GET',async()=>{
  const wait=async check=>{
    for(let i=0;i<3;i++)if(await check())return;
    throw Error('Condition did not settle');
  };
  let calls=0;
  const first={result:{points:0},primaryCheckpoint:undefined},second={result:{points:3}};
  assert.equal(await waitForCompletedContext(wait,async()=>++calls===1?{result:null}:first),first);
  assert.equal(calls,2);
  assert.equal(await waitForCompletedContext(wait,async()=>{calls++;return second;}),second);
  assert.equal(calls,3);
  await assert.rejects(waitForCompletedContext(wait,async()=>({result:null})),/did not settle/);
  await assert.rejects(waitForCompletedContext(wait,async()=>{throw Error('account changed');}),/account changed/);
});

test('visible Resume checks the exact date only on dated My Games rows, independent of a private title',async()=>{
  const {visibleResume}=await import('./qa-hosted-gameplay.mjs');
  for(const options of [{discover:true},{},{date:'2027-01-01'}]){
    const {date,discover}=options;
    const prefix=date?'Jan 1 · ':'';
    const total=date||discover?9:3;
    const correct={href:'/exact',action:'Resume ›',detail:prefix+'At bat 2 of '+total,total,done:1,visible:true,
      stamps:date?1:0,datetime:date,day:prefix};
    const testRow=async patch=>{
      const data={...correct,...patch};
      const item=selector=>({
        locator:item, waitFor:async()=>{},isVisible:async()=>data.visible&&!(selector==='.games-progress'&&data.hiddenBar)
          &&!(selector==='time'&&data.hiddenDate),
        getAttribute:async name=>name==='href'?data.href:name==='datetime'?data.datetime:null,
        innerText:async()=>selector==='time'?data.day:selector==='b'||selector==='.lineup-action'?data.action
          :selector.includes('last-')?data.detail:'Private title Resume At bat 2 of 3 '+(data.label??''),
        count:async()=>selector==='time'?data.stamps:selector.includes('data-complete')?data.done
          :selector.endsWith(':visible')&&data.hiddenSlot?2:data.total,
      });
      return visibleResume({locator:item},'/exact',total,options);
    };
    await testRow({});
    for(const bad of [{href:'/private'}, {action:'Play'}, {visible:false}, {detail:correct.detail+'0'},
      {detail:prefix+'At bat 3 of '+total},{detail:'Private title '+correct.detail},
      ...(date?[{stamps:0},{stamps:2},{hiddenDate:true},{datetime:null},{datetime:'2026-01-01'},{datetime:'private'},
        {day:'Private title'},{detail:'At bat 2 of 9'},{detail:'Jan 2 · At bat 2 of 9'}]
        :[{stamps:1},{detail:'Jan 1 · '+correct.detail}]),
      ...(discover?[]:[{hiddenBar:true},{hiddenSlot:true},{total:2},{done:2},{label:'Saved to account'},{label:'On this device'}])]){
      await assert.rejects(testRow(bad),e=>e.code==='ERR_ASSERTION'&&!/private/i.test(e.message));
    }
  }
});

test('desktop expands both results and follows only the exact Daily link to the verified score',async()=>{
  const {checkCompletedLinks}=await import('./qa-hosted-gameplay.mjs');
  const run=async({blocked,points='0',count=1}={})=>{
    const clicks=[];
    const rows={filter:({has})=>{
      let open=false;
      return {count:async()=>count,locator:selector=>selector==='a'?{
        count:async()=>1,click:async({trial})=>{assert.ok(open,'Hidden link');clicks.push([has,trial]);},
      }:{click:async()=>{open=has!==blocked;}}};
    }};
    const page={locator:s=>s,waitForURL:async url=>assert.equal(url,ORIGIN+'/daily'),
      getByRole:()=>({locator:()=>({waitFor:async()=>{},innerText:async()=>points})})};
    await checkCompletedLinks(page,rows,'/custom','/daily',0);
    assert.deepEqual(clicks,[['a[href="/custom"]',true],['a[href="/daily"]',false]]);
  };
  await run();
  for(const blocked of ['a[href="/custom"]','a[href="/daily"]'])await assert.rejects(run({blocked}),/Hidden link/);
  await assert.rejects(run({count:2}),/Wrong completed links/);
  await assert.rejects(run({points:'1'}),/Wrong Daily scorecard/);
});
