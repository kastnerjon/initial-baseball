// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,it,expect,vi} from 'vitest';
import {CreatorReport,CreatorReportBody} from './CreatorReport';

const report={total:2,players:[{name:'First Batter',correct:1}],leaders:[{rank:1,points:4,name:null},{rank:2,points:0,name:'Ace'}]};
afterEach(()=>{vi.unstubAllGlobals();});
it('shows hit rate and anonymous entries, leaving empty rates undefined',()=>{
  const html=renderToStaticMarkup(<CreatorReportBody report={report}/>);
  expect(html).toContain('50%');
  expect(html).toContain('Anonymous');
  const empty=renderToStaticMarkup(<CreatorReportBody report={{total:0,players:[{name:'First Batter',correct:0}],leaders:[]}}/>);
  expect(empty).toContain('First Batter');
  expect(empty).toContain('No eligible finishes');
  expect(empty).not.toContain('NaN');
});
it('reads only on demand, clears on departure and ignores late responses',async()=>{
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true,React});
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  let finish!:(value:Response)=>void;
  const request=vi.fn().mockResolvedValueOnce(Response.json(report)).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  vi.stubGlobal('fetch',request);
  await act(async()=>root.render(<CreatorReport owner="owner" puzzleId="id" title="Lefties"/>));
  const dialog=host.querySelector('dialog')!;
  dialog.showModal=()=>{dialog.open=true;};
  dialog.close=()=>{dialog.open=false;};
  expect(request).not.toHaveBeenCalled();
  await act(async()=>host.querySelector('button')!.click());
  expect(host.textContent).toContain('First Batter');
  await act(async()=>{window.dispatchEvent(new Event('blur'));});
  expect(host.textContent).not.toContain('First Batter');
  await act(async()=>host.querySelector('button')!.click());
  await act(async()=>{window.dispatchEvent(new Event('pagehide'));finish(Response.json(report));});
  expect(host.textContent).not.toContain('First Batter');
  act(()=>root.unmount());host.remove();
});
