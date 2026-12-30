// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://example.test/"}
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {CustomLineupCompletedResults} from './CustomLineupCompletedResults';
import type {DailyCompletedAtBat} from '@initial-baseball/shared';

const ID='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const atBats=[{pitchNumber:1,initials:'AB'}];
const completedAtBats:DailyCompletedAtBat[]=[{...atBats[0]!,outcome:'HR',hintsRevealed:0,wrongGuesses:0,resolution:'correct'}];
const snapshot=(name:string|null)=>({atBatCount:1,ownPoints:4,ownRank:1,ownDisplayName:name,eligibleCount:2,
 buckets:[{pitchNumber:0,points:2,count:1},{pitchNumber:1,points:2,count:1}],
 leaderboard:[{rank:1,points:4,displayName:name,isSelf:true},{rank:2,points:2,displayName:'Friend',isSelf:false}]});
afterEach(()=>vi.unstubAllGlobals());
it('does not fetch before admission; renders one cohort and refreshes after immutable name choice',async()=>{
 vi.stubGlobal('React',React);
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 let reads=0;let saved=false;
 vi.stubGlobal('fetch',async (url:string,init:RequestInit)=>{
  if(url.endsWith('/comparison')) {reads++;expect(init.body).toBeUndefined();return Response.json(snapshot(saved?'Guest':null));}
  if(url.endsWith('/completion/display')){
   if(init.method==='POST'){expect(JSON.parse(String(init.body))).toEqual({mode:'named',displayName:'Guest'});saved=true;return Response.json({status:'created'});}
   return Response.json(saved?{status:'saved',mode:'named',displayName:'Guest'}:{status:'not_set'});
  }
  throw new Error('Unexpected fetch');
 });
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const render=(admission:'saving'|'saved')=>root.render(<CustomLineupCompletedResults puzzleId={ID} atBats={atBats}
   completedAtBats={completedAtBats} answers={{1:'PRIVATE ANSWER'}} strikeLimit={3} admission={admission}
   retryAdmission={()=>{}} comparisonEnabled completionDisplayEnabled/>);
 try {
  await act(async()=>render('saving'));
  expect(reads).toBe(0);
  expect(host.textContent).toContain('Saving your result');
  await act(async()=>render('saved'));
  expect(reads).toBe(1);
  expect(host.textContent).not.toContain('Result saved');
  expect(host.querySelector('.custom-lineup-finished')).toBeNull();
  const card = host.querySelector('.your-nine-completed')!;
  expect(card.querySelector('.your-nine-heading')?.textContent).toBe('Your results');
  expect(card.querySelector('button')?.getAttribute('aria-expanded')).toBe('false');
  expect(card.nextElementSibling?.getAttribute('aria-label')).toBe('Leaderboard');
  expect(host.textContent).toContain('Your rank: #1 of 2');
  expect(host.textContent).toContain('Anonymous (you)');
  expect(host.textContent).toContain('100th');
  expect(host.textContent).not.toContain('PRIVATE ANSWER');
  const input=host.querySelector<HTMLInputElement>('#custom-lineup-result-name')!;
  await act(async()=>{
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Guest');
   input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  await act(async()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  expect(reads).toBe(2);
  expect(host.textContent).toContain('Guest (you)');
  expect(host.textContent).toContain('Name saved: Guest');
 } finally {act(()=>root.unmount());host.remove();}
});
it('aborts a superseded read and leaves the first score visible if comparison fails',async()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const signals:AbortSignal[]=[];let complete:(r:Response)=>void=()=>{};
 vi.stubGlobal('fetch',(_url:string,init:RequestInit)=>{
  signals.push(init.signal!);
  if(signals.length===1)return new Promise<Response>(resolve=>{complete=resolve;});
  return Promise.resolve(Response.json({}, {status:503}));
 });
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const render=(id:string)=>root.render(<CustomLineupCompletedResults puzzleId={id} atBats={atBats} completedAtBats={completedAtBats}
   answers={{}} strikeLimit={3} admission="saved" retryAdmission={()=>{}} comparisonEnabled completionDisplayEnabled={false}/>);
 try{
  await act(async()=>render(ID));
  await act(async()=>render('custom-lineup-v2-123e4567-e89b-42d3-a456-426614174001'));
  expect(signals[0]?.aborted).toBe(true);
  expect(host.textContent).toContain('Leaderboard unavailable');
  await act(async()=>complete(Response.json(snapshot('Old name'))));
  expect(host.textContent).not.toContain('Old name');
  expect(host.querySelector('.completed-comparison-score')?.textContent).toBe('4');
  expect(host.querySelector('.refined-results-summary')?.textContent).not.toContain('4 / 4 pts');
 }finally{act(()=>root.unmount());host.remove();}
});

it('shows a server-projected account name without offering a per-game name form',async()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const fetchMock=vi.fn(async (url:string,init:RequestInit)=>{
  if(url.endsWith('/comparison'))return Response.json(snapshot('Account Alias'));
  if(url.endsWith('/completion/display')&&init.method!=='POST')return Response.json({status:'saved',mode:'named',displayName:'Account Alias'});
  throw new Error('Unexpected request');
 });
 vi.stubGlobal('fetch',fetchMock);
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<CustomLineupCompletedResults puzzleId={ID} atBats={atBats}
   completedAtBats={completedAtBats} answers={{}} strikeLimit={3} admission="saved"
   retryAdmission={()=>{}} comparisonEnabled completionDisplayEnabled/>));
  expect(host.textContent).toContain('Account Alias (you)');
  expect(host.textContent).toContain('Name saved: Account Alias');
  expect(host.querySelector('form')).toBeNull();
  expect(fetchMock.mock.calls.some(([url,init])=>url.endsWith('/completion/display')&&init.method==='POST')).toBe(false);
 }finally{act(()=>root.unmount());host.remove();}
});

it('restores a verified cross-device snapshot without browser credential requests or naming',async()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const fetchMock=vi.fn();vi.stubGlobal('fetch',fetchMock);
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<CustomLineupCompletedResults puzzleId={ID} atBats={atBats}
   completedAtBats={completedAtBats} answers={{1:'PRIVATE ANSWER'}} strikeLimit={3} admission="saved"
   retryAdmission={()=>{}} comparisonEnabled completionDisplayEnabled={false} verifiedSnapshot={snapshot('Account Alias')}/>));
  expect(host.textContent).toContain('Your rank: #1 of 2');
  expect(host.textContent).toContain('Account Alias (you)');
  expect(host.querySelector('form')).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
 }finally{act(()=>root.unmount());host.remove();}
});
it('retains the private duplicate score without a second leaderboard entry or naming form',async()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const fetchMock=vi.fn();vi.stubGlobal('fetch',fetchMock);
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<CustomLineupCompletedResults puzzleId={ID} atBats={atBats}
   completedAtBats={completedAtBats} answers={{}} strikeLimit={3} admission="private"
   retryAdmission={()=>{}} comparisonEnabled completionDisplayEnabled/>));
  expect(host.textContent).toContain('Your first eligible score remains on the leaderboard.');
  expect(host.querySelector('.completed-comparison-score')?.textContent).toBe('4');
  expect(host.querySelector('.refined-results-summary')?.textContent).not.toContain('4 / 4 pts');
  expect(host.querySelector('form')).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
 }finally{act(()=>root.unmount());host.remove();}
});

it('renders and copies the issued title on restored Custom results without leaking answers',async()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const writeText=vi.fn(async(_text:string)=>{});
 const original=Object.getOwnPropertyDescriptor(navigator,'clipboard');
 Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const title='Classic Mets and players they were traded for';
 try{
  await act(async()=>root.render(<CustomLineupCompletedResults puzzleId={ID} displayTitle={title}
   atBats={atBats} completedAtBats={completedAtBats} answers={{1:'PRIVATE ANSWER'}}
   strikeLimit={3} admission="saved" retryAdmission={()=>{}} comparisonEnabled={false}
   completionDisplayEnabled={false} verifiedSnapshot={null}/>));
  const share=host.querySelector('.share-text')!.textContent!;
  expect(share.split('\n').slice(0,2)).toEqual([title,'by Initial Baseball']);
  expect(share).toContain('/custom/'+ID);
  expect(share).not.toContain('PRIVATE ANSWER');
  await act(async()=>host.querySelector<HTMLButtonElement>('.share-copy-inline')!.click());
  expect(writeText).toHaveBeenCalledWith(share);
 }finally{
  act(()=>root.unmount());host.remove();
  if(original)Object.defineProperty(navigator,'clipboard',original);
  else Reflect.deleteProperty(navigator,'clipboard');
 }
});

it('leaves failed submissions actionable and keeps private eligibility visible',async()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const retry=vi.fn();
 const host=document.createElement('div');const root=createRoot(host);
 const render=(admission:'error'|'private')=>root.render(<CustomLineupCompletedResults
   puzzleId={ID} atBats={atBats} completedAtBats={completedAtBats} answers={{}} strikeLimit={3}
   admission={admission} retryAdmission={retry} comparisonEnabled completionDisplayEnabled={false}/>);
 try{
  await act(async()=>render('error'));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Could not save');
  await act(async()=>host.querySelector<HTMLButtonElement>('.custom-lineup-finished button')!.click());
  expect(retry).toHaveBeenCalledTimes(1);
  await act(async()=>render('private'));
  expect(host.textContent).toContain('first eligible score');
  expect(host.querySelector('.custom-lineup-finished')).toBeNull();
  expect(host.querySelector('.your-nine-beat')).toBeNull();
 }finally{act(()=>root.unmount());}
});
