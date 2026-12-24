// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { AccountLineupGate, useAccountLineupContext } from './AccountLineupGate';
import type { AccountGameResult } from '../accountGameResultsContract';
const owner = '123e4567-e89b-42d3-a456-426614174099';
const other = '123e4567-e89b-42d3-a456-426614174098';
const attempt = '123e4567-e89b-42d3-a456-426614174097';
const id = 'custom-lineup-v2-'+attempt;
const result: AccountGameResult = {
  resultKey: 'custom_v2:'+attempt, lineupId: id, lineupTitle:'Favorite Mets', lineupNumber:null,
  lineupDate:null, rulesetVersion:'points-v4', recordedAt:'2026-12-22T12:00:00Z',
  points:4, maximumPoints:4, lineupLength:1, strikeouts:0, populationAdmitted:true, strikeLimit:3,
  atBats:[{pitchNumber:1,initials:'AB',outcome:'HR',hintsRevealed:0,wrongGuesses:0,resolution:'correct',score:4}],
};
const mockFetch = vi.fn<typeof fetch>();
let root: Root, host: HTMLDivElement;
(globalThis as Record<string,unknown>).React=React;
function Game() { const ctx=useAccountLineupContext(); return <p>{ctx?.saveScope==='guest'?'Guest game':'Account game'}</p>; }
beforeEach(() => {
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  mockFetch.mockReset();
  vi.stubGlobal('fetch',mockFetch);
  vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(() => {act(()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('account-aware lineup gate',()=>{
  it('opens a known cookieless guest immediately without a new startup request',async()=>{
    await act(async()=>{root.render(<AccountLineupGate lineupId={id} initiallyGuest><Game/></AccountLineupGate>);});
    expect(host.textContent).toContain('Guest game');
    expect(mockFetch).not.toHaveBeenCalled();
  });
  it('keeps previously verified guest gameplay visible after an offline focus and rechecks on reconnect',async()=>{
    await act(async()=>{root.render(<AccountLineupGate lineupId={id} initiallyGuest><Game/></AccountLineupGate>);});
    mockFetch.mockRejectedValueOnce(new Error('offline'));
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(host.textContent).toContain('Guest game');
    expect(host.querySelector('[hidden]')).toBeNull();
    expect(host.textContent).toContain('Account check unavailable');
    mockFetch.mockResolvedValueOnce(Response.json({accountId:owner,saveScope:'a'.repeat(64),result:null}));
    await act(async()=>{window.dispatchEvent(new Event('online'));});
    expect(host.textContent).not.toContain('Guest game');
    expect(host.textContent).toContain('Account game');
  });
  it('never falls back to guest or retains account results when focus verification fails',async()=>{
    mockFetch.mockResolvedValueOnce(Response.json({accountId:owner,saveScope:'a'.repeat(64),result}));
    await act(async()=>{root.render(<AccountLineupGate lineupId={id} initiallyGuest={false}><Game/></AccountLineupGate>);});
    expect(host.textContent).toContain('Favorite Mets');
    mockFetch.mockRejectedValueOnce(new Error('offline'));
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(host.textContent).not.toContain('Favorite Mets');
    expect(host.textContent).not.toContain('Guest game');
    expect(host.textContent).toContain('Could not verify your saved game');
  });
  it('restores a completed account result, not a fresh game, and clears it after an account switch',async()=>{
    mockFetch.mockResolvedValueOnce(Response.json({accountId:owner,saveScope:'a'.repeat(64),result}));
    await act(async()=>{root.render(<AccountLineupGate lineupId={id} initiallyGuest={false}><Game/></AccountLineupGate>);});
    expect(host.textContent).toContain('Already completed');
    expect(host.textContent).toContain('Favorite Mets');
    expect(host.textContent).not.toContain('Account game');
    mockFetch.mockResolvedValueOnce(Response.json({accountId:other,saveScope:'b'.repeat(64),result:null}));
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(host.textContent).not.toContain('Favorite Mets');
    expect(host.textContent).toContain('Account game');
  });
  it('passes reveal data only to a verified completed renderer and clears it after switch',async()=>{
    function Renderer() {const ctx=useAccountLineupContext();return <p>{ctx?.result ? ctx.completedDetails?.resolvedNames?.[0] : 'Active game'}</p>;}
    mockFetch.mockResolvedValueOnce(Response.json({accountId:owner,saveScope:'a'.repeat(64),result,
      completedDetails:{resolvedNames:['A Batter'],customSnapshot:null}}));
    await act(async()=>{root.render(<AccountLineupGate lineupId={id} initiallyGuest={false} restoreCompleted><Renderer/></AccountLineupGate>);});
    expect(host.textContent).toContain('A Batter');
    mockFetch.mockResolvedValueOnce(Response.json({accountId:other,saveScope:'b'.repeat(64),result:null}));
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(host.textContent).not.toContain('A Batter');
    expect(host.textContent).toContain('Active game');
  });
  it('rejects reveal data on an active context',async()=>{
    mockFetch.mockResolvedValueOnce(Response.json({accountId:owner,saveScope:'a'.repeat(64),result:null,
      completedDetails:{resolvedNames:['A Batter'],customSnapshot:null}}));
    await act(async()=>{root.render(<AccountLineupGate lineupId={id} initiallyGuest={false}><Game/></AccountLineupGate>);});
    expect(host.textContent).toContain('Could not verify your saved game');
    expect(host.textContent).not.toContain('A Batter');
  });
  it('rejects a result for a different lineup and does not silently open a guest game',async()=>{
    mockFetch.mockResolvedValueOnce(Response.json({accountId:owner,saveScope:'a'.repeat(64),
      result:{...result,lineupId:'custom-lineup-v2-'+other}}));
    await act(async()=>{root.render(<AccountLineupGate lineupId={id} initiallyGuest={false}><Game/></AccountLineupGate>);});
    expect(host.textContent).toContain('Could not verify your saved game');
    expect(host.textContent).not.toContain('Guest game');
  });
});

describe('Primary canonical resume through the account gate',()=>{
  const daily='daily-2026-12-24-editorial-abcdef01';
  const metadata={accountId:owner,saveScope:'a'.repeat(64),result:null,primaryCheckpoint:{kind:'active',attemptId:attempt,revision:1}};
  const token=(x:string)=>'primary-daily-signed-attempt-v1.'+x+'.signature';
  const resume={kind:'active',lineupId:daily,attemptId:attempt,revision:1,progressionToken:token('base'),completedAtBats:[],
    resolvedNames:[],strikeCount:1,hintBundle:{pitchNumber:1,revealedCount:0,hints:['main_decade','teams','position','stats'].map((hintType,i)=>({
      slot:i+1,hintType,hintLabel:'Hint '+(i+1),hintValue:'Active clue'})),checkpoints:Array.from({length:4},(_,i)=>({revealedCount:i+1,progressionToken:token('hint'+(i+1))}))}};
  function Renderer(){const ctx=useAccountLineupContext();return <p>{ctx?.primaryResume?'Resumed revision '+ctx.primaryResume.revision:ctx?.result?'Completed score':'Fresh game'}</p>;}
  function installLock(){
    const request=vi.fn(async(_name:string,_options:unknown,callback:()=>Promise<unknown>)=>callback());
    Object.defineProperty(navigator,'locks',{configurable:true,value:{request}});
    return request;
  }
  afterEach(()=>{Reflect.deleteProperty(navigator,'locks');});
  it('waits for verified resume, holds the shared cookie lock, and refreshes remote revisions',async()=>{
    const lock=installLock();
    mockFetch.mockResolvedValueOnce(Response.json(metadata)).mockResolvedValueOnce(Response.json(resume));
    await act(async()=>{root.render(<AccountLineupGate lineupId={daily} initiallyGuest={false}><Renderer/></AccountLineupGate>);});
    expect(host.textContent).toContain('Resumed revision 1');
    expect(lock).toHaveBeenCalledWith('initial-baseball:primary-game-browser:v1',{mode:'exclusive'},expect.any(Function));
    expect(mockFetch.mock.calls[1]?.[0]).toBe('/api/daily/account-resume');
    expect(mockFetch.mock.calls[1]?.[1]?.headers).toMatchObject({'x-expected-account-id':owner});
    mockFetch.mockResolvedValueOnce(Response.json({...metadata,primaryCheckpoint:{...metadata.primaryCheckpoint,revision:2}}))
      .mockResolvedValueOnce(Response.json({...resume,revision:2}));
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(host.textContent).toContain('Resumed revision 2');
    mockFetch.mockResolvedValueOnce(Response.json({accountId:other,saveScope:'b'.repeat(64),result:null}));
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(host.textContent).toContain('Fresh game');
    expect(host.textContent).not.toContain('Resumed revision');
  });
  it('recovers a terminal receipt and re-reads exact verified result instead of restarting',async()=>{
    installLock();
    const completed={...result,resultKey:'primary_signed:primary-signed-'+attempt,lineupId:daily,lineupTitle:'Daily Nine',lineupNumber:242,
      lineupDate:'2026-12-24',lineupLength:9,maximumPoints:36,points:36,
      atBats:Array.from({length:9},(_,i)=>({...result.atBats[0],pitchNumber:i+1}))};
    mockFetch.mockResolvedValueOnce(Response.json({...metadata,primaryCheckpoint:{kind:'terminal',attemptId:attempt,revision:9}}))
      .mockResolvedValueOnce(Response.json({kind:'completed',lineupId:daily}))
      .mockResolvedValueOnce(Response.json({accountId:owner,saveScope:'a'.repeat(64),result:completed}));
    await act(async()=>{root.render(<AccountLineupGate lineupId={daily} initiallyGuest={false} restoreCompleted><Renderer/></AccountLineupGate>);});
    expect(host.textContent).toContain('Completed score');
    expect(host.textContent).not.toContain('Fresh game');
  });
  it('does not render an empty game when a known checkpoint cannot be restored',async()=>{
    installLock();
    mockFetch.mockResolvedValueOnce(Response.json(metadata)).mockResolvedValueOnce(Response.json({kind:'missing',lineupId:daily}));
    await act(async()=>{root.render(<AccountLineupGate lineupId={daily} initiallyGuest={false}><Renderer/></AccountLineupGate>);});
    expect(host.textContent).toContain('Could not verify your saved game');
    expect(host.textContent).not.toContain('Fresh game');
  });
});

it('reopens Custom gameplay only when a verified canonical checkpoint changes on reentry',async()=>{
  let mounts=0;
  function Session(){React.useEffect(()=>{mounts++;},[]);return <p>Custom session</p>;}
  const active={accountId:owner,saveScope:'a'.repeat(64),result:null,customCheckpoint:{attemptId:attempt,revision:1}};
  mockFetch.mockResolvedValueOnce(Response.json(active));
  await act(async()=>{root.render(<AccountLineupGate lineupId={id} initiallyGuest={false}><Session/></AccountLineupGate>);});
  expect(mounts).toBe(1);
  mockFetch.mockResolvedValueOnce(Response.json(active));
  await act(async()=>{window.dispatchEvent(new Event('focus'));});
  expect(mounts).toBe(1);
  mockFetch.mockResolvedValueOnce(Response.json({...active,customCheckpoint:{attemptId:attempt,revision:2}}));
  await act(async()=>{window.dispatchEvent(new Event('focus'));});
  expect(mounts).toBe(2);
  mockFetch.mockResolvedValueOnce(Response.json({...active,customCheckpoint:{attemptId:attempt,revision:3,browserKeyDigest:'private'}}));
  await act(async()=>{window.dispatchEvent(new Event('focus'));});
  expect(host.textContent).toContain('Could not verify your saved game');
  expect(host.textContent).not.toContain('Custom session');
});
