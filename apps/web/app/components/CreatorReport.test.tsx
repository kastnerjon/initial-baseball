// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {CreatorReport,CreatorReportBody} from './CreatorReport';
import {scoreBars} from '../atBatBars';

const report={username:'Yoni',title:'Lefties',issuedAt:'2026-12-20',average:2,total:2,players:[{name:'First Batter',average:2}],leaders:[{rank:1,points:4,name:null},{rank:2,points:0,name:'Ace'}]};
const summary={kind:'summary',title:report.title,issuedAt:report.issuedAt,listed:false};
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it('shows points per at-bat and anonymous entries, leaving empty scores undefined',()=>{
  const html=renderToStaticMarkup(<CreatorReportBody report={report}/>);
  expect(html).toContain('Lineup');
  expect(html).toContain('Avg score');
  expect(html).not.toContain('%');
  expect(html).toContain('Anonymous');
  expect(html.indexOf('Lineup')).toBeLessThan(html.indexOf('Leaderboard'));
  expect(html).not.toContain('<details');
  const empty=renderToStaticMarkup(<CreatorReportBody report={{...report,average:null,total:0,players:[{name:'First Batter',average:null}],leaders:[]}}/>);
  expect(empty).toContain('First Batter');
  expect(empty).toContain('No eligible finishes');
  expect(empty).not.toContain('NaN');
});
it('reads on the dedicated page, clears on departure and ignores late responses',async()=>{
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  let finish!:(value:Response)=>void;
  const request=vi.fn().mockResolvedValueOnce(Response.json(report)).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  vi.stubGlobal('fetch',request);
  await act(async()=>root.render(<CreatorReport puzzleId="id"/>));
  expect(host.textContent).toContain('First Batter');
  expect(host.textContent).toContain('2.0/4');
  expect(host.querySelector('.ib-report-meta')?.textContent).not.toMatch(/Public|Link only/);
  await act(async()=>host.querySelector('button')!.click());
  expect(host.textContent).toContain('Created by Yoni');
  expect(host.textContent).not.toContain('Creator credit');
  expect(host.querySelector('dialog')).toBeNull();
  await act(async()=>{window.dispatchEvent(new Event('blur'));});
  expect(host.textContent).not.toContain('First Batter');
  await act(async()=>{window.dispatchEvent(new Event('focus'));});
  await act(async()=>{window.dispatchEvent(new Event('pagehide'));finish(Response.json(report));});
  expect(host.textContent).not.toContain('First Batter');
  act(()=>root.unmount());host.remove();
});
it.each([new Response(null,{status:503}),Response.json({}),Response.json({...summary,players:report.players}),
  Response.json({...summary,listed:'false'}),Response.json({...report,players:[{}]})])(
  'requires owner evidence before showing Share or management on retryable failure %#',async failure=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(failure).mockResolvedValueOnce(Response.json(report)));
  const host=document.createElement('div');
  const root=createRoot(host);
  await act(async()=>root.render(<CreatorReport puzzleId={puzzle} attributionEnabled communityEnabled/>));
  expect(host.textContent).toContain('Lineup unavailable');
  expect(host.textContent).not.toMatch(/Lefties|Share|Manage|Community listing|First Batter/);
  expect(host.querySelector('button')?.textContent).toBe('Try again');
  await act(async()=>host.querySelector('button')!.click());
  expect(host.textContent).toContain('First Batter');
  act(()=>root.unmount());
});
it('keeps only the verified friend link and attribution available when stats fail',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json(summary,{headers:{'x-creator-management':context}}))
    .mockResolvedValueOnce(new Response(null,{status:503})).mockResolvedValueOnce(missing()));
  const host=document.createElement('div');
  const root=createRoot(host);
  await act(async()=>root.render(<CreatorReport puzzleId={puzzle} attributionEnabled communityEnabled/>));
  expect(host.textContent).toContain('Link only · ');
  expect(host.textContent).not.toMatch(/First Batter|Community listing|Manage|Top scores/);
  await act(async()=>host.querySelector('button')!.click());
  expect(host.querySelector('a[href="/custom/'+puzzle+'"]')).toBeTruthy();
  expect(host.textContent).toContain('Copy friend link');
  expect(host.textContent).toContain('Could not check the public name');
  await act(async()=>host.querySelector<HTMLButtonElement>('.creator-account-secondary')!.click());
  expect(host.textContent).not.toMatch(/Share|Link only|Lefties|Copy friend link/);
  act(()=>root.unmount());
});
it('lets an owner remove an earlier public name independently of stats',async()=>{
  const request=vi.fn().mockResolvedValueOnce(Response.json(summary))
    .mockResolvedValueOnce(Response.json({alias:'Old Name'}))
    .mockResolvedValueOnce(Response.json({alias:null}));
  vi.stubGlobal('fetch',request);
  const host=document.createElement('div');
  const root=createRoot(host);
  await act(async()=>root.render(<CreatorReport puzzleId={puzzle} attributionEnabled/>));
  await act(async()=>host.querySelector('button')!.click());
  expect(host.textContent).toContain('Friend link shows Old Name');
  await act(async()=>host.querySelector<HTMLButtonElement>('.custom-creator-attribution button')!.click());
  expect(host.textContent).toContain('Name removed.');
  act(()=>root.unmount());
});

const puzzle='custom-lineup-v2-11111111-1111-4111-8111-111111111111';
const context='a'.repeat(64);
const privateReport=()=>Response.json(report,{headers:{'x-creator-management':context}});
const missing=()=>new Response(null,{status:404});

it('clears a timed-out read even if its response arrives after retry',async()=>{
  vi.useFakeTimers();
  let finish!:(value:Response)=>void;
  const request=vi.fn().mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce(missing());
  vi.stubGlobal('fetch',request);
  const host=document.createElement('div');
  const root=createRoot(host);
  await act(async()=>root.render(<CreatorReport puzzleId={puzzle}/>));
  await act(async()=>{await vi.advanceTimersByTimeAsync(12000);});
  expect(request.mock.calls[0]![1].signal.aborted).toBe(true);
  expect(host.textContent).toContain('Request timed out.');
  expect(host.textContent).not.toContain('Share');
  await act(async()=>host.querySelector('button')!.click());
  await act(async()=>finish(privateReport()));
  expect(host.querySelector('button')).toBeNull();
  act(()=>root.unmount());
});
it('keeps tied leaders, 3 to 10 disclosure and the collapsed at-bat chart',async()=>{
  const chart=scoreBars([0,0,0,0,11,0,0,0,0],11);
  const leaders=Array.from({length:10},()=>({name:null,points:2,rank:1}));
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json({...report,total:11,leaders,
    players:[{...report.players[0],chart}]})));
  const host=document.createElement('div');
  const root=createRoot(host);
  await act(async()=>root.render(<CreatorReport puzzleId={puzzle}/>));
  const rows=()=>host.querySelectorAll('[aria-label="Leaderboard"] tbody tr');
  expect(rows()).toHaveLength(3);
  expect(host.querySelector('h2')?.textContent).toBe('Top scores');
  expect(host.querySelector('details')?.open).toBe(false);
  await act(async()=>host.querySelector<HTMLButtonElement>('.ib-report-scores button')!.click());
  expect(rows()).toHaveLength(10);
  expect(rows()[9]?.textContent).toBe('1Anonymous2 pts');
  await act(async()=>host.querySelector('summary')!.click());
  await act(async()=>host.querySelector<HTMLButtonElement>('.ab-toggle')!.click());
  expect(host.querySelector('.ab-detail')?.textContent).toContain('11 plays');
  act(()=>root.unmount());
});
it('forgets pending copy and listing feedback when switching puzzles and when losing ownership',async()=>{
  let copied!:()=>void,listed!:(response:Response)=>void;
  const writeText=vi.fn(()=>new Promise<void>(resolve=>{copied=resolve;}));
  vi.stubGlobal('navigator',{clipboard:{writeText}});
  const status={creator:'Ace',revision:1,title:report.title,state:'public'};
  const request=vi.fn().mockResolvedValueOnce(privateReport())
    .mockImplementationOnce(()=>new Promise(resolve=>{listed=resolve;}))
    .mockResolvedValueOnce(Response.json({...report,listed:true}))
    .mockResolvedValueOnce(Response.json(status)).mockResolvedValueOnce(new Response(null,{status:503}))
    .mockResolvedValueOnce(Response.json({...status,state:'unlisted'}))
    .mockResolvedValueOnce(missing());
  vi.stubGlobal('fetch',request);
  const host=document.createElement('div');
  const root=createRoot(host);
  const click=async(selector:string)=>{await act(async()=>host.querySelector<HTMLButtonElement>(selector)!.click());};
  const manageButton='.ib-report > .creator-account-actions > button';
  await act(async()=>root.render(<CreatorReport puzzleId={puzzle} communityEnabled/>));
  await click('.ib-action');await click('.ib-report-share button');await click(manageButton);
  expect(writeText).toHaveBeenCalledWith(location.origin+'/custom/'+puzzle);
  await act(async()=>root.render(<CreatorReport puzzleId={puzzle.slice(0,-1)+'2'} communityEnabled/>));
  expect(request.mock.calls[1]![1].signal.aborted).toBe(true);
  expect(host.textContent).not.toMatch(/Manage|Copy friend link/);
  await click('.ib-action');
  await act(async()=>{copied();listed(Response.json({...status,state:'unlisted'}));});
  expect(host.textContent).not.toContain('Link copied.');
  expect(host.textContent).toContain('Public · ');
  await click(manageButton);await click('.creator-account-actions .creator-account-actions > button');
  expect(host.querySelector('.ib-report-meta')?.textContent).not.toMatch(/Public|Link only/);
  await click('.ib-report > .creator-account-actions > button:last-of-type');
  expect(host.textContent).toContain('Link only · ');
  await click(manageButton);await click(manageButton);
  expect(host.textContent).not.toMatch(/Share|Link only|Lefties|First Batter|Community listing/);
  act(()=>root.unmount());
});

async function manage(request:ReturnType<typeof vi.fn>,run:(host:HTMLElement,click:(selector:string)=>Promise<void>)=>Promise<void>){
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('fetch',request);
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  const click=async(selector:string)=>{await act(async()=>host.querySelector<HTMLButtonElement>(selector)!.click());};
  try{
    await act(async()=>root.render(<CreatorReport puzzleId={puzzle}/>));
    await click('.creator-account-actions > button');
    const dialog=host.querySelector('dialog')!;
    // Real modal focus, Escape and keyboard order are exercised in Chromium.
    dialog.showModal=()=>{dialog.open=true;};
    dialog.close=()=>{dialog.open=false;dialog.dispatchEvent(new Event('close'));};
    await click('[aria-haspopup="dialog"]');
    await run(host,click);
  }finally{act(()=>root.unmount());host.remove();vi.useRealTimers();}
}
const confirmDelete='dialog .creator-delete';
it('requires confirmation of the title, prevents duplicate sends and retries a lost acknowledgement',async()=>{
  let finish!:(value:Response)=>void;
  const request=vi.fn().mockResolvedValueOnce(privateReport())
    .mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}))
    .mockResolvedValueOnce(Response.json({deleted:true}));
  await manage(request,async(host,click)=>{
    const dialog=host.querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain(report.title);
    expect(dialog.textContent).toContain('Existing games and results will be preserved');
    await click('dialog button');
    expect(dialog.open).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
    await click('[aria-haspopup="dialog"]');
    const submit=host.querySelector<HTMLButtonElement>(confirmDelete)!;
    act(()=>{submit.click();submit.click();});
    expect(request).toHaveBeenCalledTimes(2);
    expect(submit.disabled).toBe(true);
    expect(dialog.dispatchEvent(new Event('cancel',{cancelable:true}))).toBe(false);
    await act(async()=>finish(Response.json({deleted:false})));
    expect(host.textContent).toContain('Retry deletion');
    expect(host.textContent).not.toContain('Lineup deleted.');
    await click(confirmDelete);
    expect(request).toHaveBeenCalledTimes(3);
    for(const [url,init] of request.mock.calls.slice(1)){
      expect(url).toBe('/api/account/creator-report');
      expect(init.method).toBe('POST');
      expect(init.body).toBeUndefined();
      expect(init.headers).toEqual({'x-creator-management':context,'x-creator-action':'delete','x-creator-lineup':puzzle});
    }
    expect(host.textContent).toContain('Lineup deleted.');
    expect(host.textContent).not.toContain('First Batter');
    expect(host.querySelector('button')).toBeNull();
    expect(document.activeElement).toBe(host.querySelector('a[href="/account/creations"]'));
    await act(async()=>{window.dispatchEvent(new Event('blur'));window.dispatchEvent(new Event('focus'));});
    expect(request).toHaveBeenCalledTimes(3);
    expect(host.querySelector('button')).toBeNull();
  });
});
it('rechecks when dismissing an uncertain timeout, never assuming the write failed',async()=>{
  const request=vi.fn().mockResolvedValueOnce(privateReport()).mockImplementationOnce((_url,{signal})=>
    new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new Error())))).mockResolvedValueOnce(missing());
  await manage(request,async(host,click)=>{
    vi.useFakeTimers();
    await click(confirmDelete);
    await act(async()=>{await vi.advanceTimersByTimeAsync(12000);});
    expect(host.textContent).toContain('Retry deletion');
    await click('dialog button');
    expect(request).toHaveBeenCalledTimes(3);
    expect(host.textContent).toContain('Lineup unavailable.');
    expect(host.querySelector('button')).toBeNull();
  });
});
it('drops a delayed success when leaving and never restores management for a different account',async()=>{
  let finish!:(value:Response)=>void;
  const request=vi.fn().mockResolvedValueOnce(privateReport())
    .mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce(missing());
  await manage(request,async(host,click)=>{
    await click(confirmDelete);
    act(()=>{window.dispatchEvent(new Event('blur'));});
    expect(request.mock.calls[1]![1].signal.aborted).toBe(true);
    expect(host.textContent).not.toContain(report.title);
    expect(host.querySelector('dialog')).toBeNull();
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    await act(async()=>finish(Response.json({deleted:true})));
    expect(host.textContent).toContain('Lineup unavailable.');
    expect(host.textContent).not.toContain('Lineup deleted.');
    expect(host.querySelector('button')).toBeNull();
  });
});
it.each([401,403,404,409])('clears private controls on rejected deletion (%s)',async status=>{
  const request=vi.fn().mockResolvedValueOnce(privateReport()).mockResolvedValueOnce(new Response(null,{status}));
  await manage(request,async(host,click)=>{
    await click(confirmDelete);
    expect(host.textContent).toContain('Lineup unavailable.');
    expect(host.textContent).not.toContain(report.title);
    expect(host.querySelector('button')).toBeNull();
  });
});

it.each(['','invalid'])('keeps the original listing and Share without valid management context (%s)',async value=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json(report,{headers:{'x-creator-management':value}}))
    .mockResolvedValueOnce(Response.json({state:'public',creator:'Ace',revision:1,title:report.title})));
  const host=document.createElement('div');
  const root=createRoot(host);
  try{
    await act(async()=>root.render(<CreatorReport puzzleId={puzzle} communityEnabled/>));
    await act(async()=>host.querySelector<HTMLButtonElement>('.creator-account-actions > button')!.click());
    expect(host.textContent).toContain('Share');
    expect(host.textContent).toContain('Community listing');
    expect(host.textContent).toContain('Unlist');
    expect(host.textContent).not.toContain('Delete lineup');
    expect(host.querySelector('dialog')).toBeNull();
  }finally{act(()=>root.unmount());}
});

it.each([401,403,404,409])('closes every owner action on attribution denial %i',async status=>{
  const write=status===403||status===404;
  const fetcher=vi.fn().mockResolvedValueOnce(Response.json(status<404?report:summary,{headers:{'x-creator-management':context}}));
  if(write)fetcher.mockResolvedValueOnce(Response.json({alias:'Ace'}));
  fetcher.mockResolvedValueOnce(new Response(null,{status}));
  vi.stubGlobal('fetch',fetcher);
  const host=document.createElement('div');
  const root=createRoot(host);
  await act(async()=>root.render(<CreatorReport puzzleId={puzzle} attributionEnabled communityEnabled/>));
  await act(async()=>host.querySelector<HTMLButtonElement>('.ib-action')!.click());
  if(write)await act(async()=>host.querySelector<HTMLButtonElement>('.custom-creator-attribution button')!.click());
  expect(host.textContent).toContain('Lineup unavailable');
  expect(host.textContent).not.toMatch(/Lefties|First Batter|Share|Copy friend link|Manage|Top scores/);
  expect(host.querySelector('a[href^="/custom/"]')).toBeNull();
  act(()=>root.unmount());
});

it('ignores a late attribution denial after returning to a freshly verified page',async()=>{
  let deny!:(response:Response)=>void;
  const fetcher=vi.fn().mockResolvedValueOnce(Response.json(report))
    .mockImplementationOnce(()=>new Promise(resolve=>{deny=resolve;}))
    .mockResolvedValueOnce(Response.json(report));
  vi.stubGlobal('fetch',fetcher);
  const host=document.createElement('div');
  const root=createRoot(host);
  await act(async()=>root.render(<CreatorReport puzzleId={puzzle} attributionEnabled/>));
  await act(async()=>host.querySelector<HTMLButtonElement>('.ib-action')!.click());
  await act(async()=>{window.dispatchEvent(new Event('blur'));});
  await act(async()=>{window.dispatchEvent(new Event('focus'));});
  await act(async()=>deny(new Response(null,{status:401})));
  expect(host.textContent).toContain('First Batter');
  expect(host.textContent).not.toContain('Lineup unavailable');
  act(()=>root.unmount());
});

it.each([null,'','{','null','{"error":"unavailable"}','{"error":"blocked"}'])(
  'requires an explicit moderation response to keep owner controls on a listing 403 (%s)',async body=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(privateReport())
      .mockResolvedValueOnce(new Response(body,{status:403})));
    const host=document.createElement('div');
    const root=createRoot(host);
    try{
      await act(async()=>root.render(<CreatorReport puzzleId={puzzle} communityEnabled/>));
      await act(async()=>host.querySelector<HTMLButtonElement>('.ib-action')!.click());
      await act(async()=>host.querySelector<HTMLButtonElement>('.creator-account-actions > button')!.click());
      if(body==='{"error":"blocked"}'){
        expect(host.textContent).toContain('Removed from Discover');
        expect(host.textContent).toContain('Copy friend link');
      }else{
        expect(host.textContent).toContain('Lineup unavailable');
        expect(host.textContent).not.toMatch(/Lefties|First Batter|Share|Copy friend link|Manage|Delete lineup/);
        expect(host.querySelector('a[href^="/custom/"]')).toBeNull();
      }
    }finally{act(()=>root.unmount());}
  });
