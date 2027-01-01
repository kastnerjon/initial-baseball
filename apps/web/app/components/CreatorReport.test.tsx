// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,it,expect,vi} from 'vitest';
import {CreatorReport,CreatorReportBody} from './CreatorReport';

const report={username:'Yoni',title:'Lefties',issuedAt:'2026-12-20',average:2,total:2,players:[{name:'First Batter',average:2}],leaders:[{rank:1,points:4,name:null},{rank:2,points:0,name:'Ace'}]};
afterEach(()=>{vi.unstubAllGlobals();});
it('shows points per at-bat and anonymous entries, leaving empty scores undefined',()=>{
  const html=renderToStaticMarkup(<CreatorReportBody report={report}/>);
  expect(html).toContain('Lineup');
  expect(html).toContain('Avg score');
  expect(html).not.toContain('%');
  expect(html).toContain('Anonymous');
  const empty=renderToStaticMarkup(<CreatorReportBody report={{...report,average:null,total:0,players:[{name:'First Batter',average:null}],leaders:[]}}/>);
  expect(empty).toContain('First Batter');
  expect(empty).toContain('No eligible finishes');
  expect(empty).not.toContain('NaN');
});
it('reads on the dedicated page, clears on departure and ignores late responses',async()=>{
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true,React});
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  let finish!:(value:Response)=>void;
  const request=vi.fn().mockResolvedValueOnce(Response.json(report)).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  vi.stubGlobal('fetch',request);
  await act(async()=>root.render(<CreatorReport puzzleId="id"/>));
  expect(host.textContent).toContain('First Batter');
  expect(host.textContent).toContain('2.0/4');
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
it('keeps the public friend link available when stats fail',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(null,{status:503})));
  const host=document.createElement('div');
  const root=createRoot(host);
  await act(async()=>root.render(<CreatorReport puzzleId="fixture" attributionEnabled/>));
  expect(host.textContent).toContain('Lineup unavailable');
  await act(async()=>host.querySelector('button')!.click());
  expect(host.querySelector('a[href="/custom/fixture"]')).toBeTruthy();
  expect(host.textContent).toContain('Copy friend link');
  expect(host.textContent).toContain('Could not check the public name');
  act(()=>root.unmount());
});
it('lets an owner remove an earlier public name independently of stats',async()=>{
  const request=vi.fn().mockResolvedValueOnce(new Response(null,{status:503}))
    .mockResolvedValueOnce(Response.json({alias:'Old Name'}))
    .mockResolvedValueOnce(Response.json({alias:null}));
  vi.stubGlobal('fetch',request);
  const host=document.createElement('div');
  const root=createRoot(host);
  await act(async()=>root.render(<CreatorReport puzzleId="fixture" attributionEnabled/>));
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
