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
  await act(async()=>root.render(<CreatorReport puzzleId="fixture"/>));
  expect(host.textContent).toContain('Lineup unavailable');
  await act(async()=>host.querySelector('button')!.click());
  expect(host.querySelector('a[href="/custom/fixture"]')).toBeTruthy();
  expect(host.textContent).toContain('Copy friend link');
  act(()=>root.unmount());
});
