// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { AtBatCard } from './AtBatCard';
import { AccountLineupGate, useAccountLineupContext, useAccountLineupRefresh } from './AccountLineupGate';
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
  it('keeps the Custom guess field focused during a same-page account check',async()=>{
    function Guess() { return <input aria-label="Guess the player" data-lineup-guess-input="" />; }
    const session={accountId:owner,saveScope:'a'.repeat(64),result:null};
    mockFetch.mockResolvedValueOnce(Response.json(session));
    await act(async()=>{root.render(<AccountLineupGate lineupId={id} initiallyGuest={false}><Guess/></AccountLineupGate>);});
    const input=host.querySelector('input');
    expect(input).not.toBeNull();
    input?.focus();
    let reply!: (response: Response) => void;
    mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{reply=resolve;}));
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[hidden]')).toBeNull();
    expect(document.activeElement).toBe(input);
    await act(async()=>{reply(Response.json(session));});
    expect(document.activeElement).toBe(input);
  });
  it('keeps a visible Custom game editable on tap, window blur, second tap and focus',async()=>{
    function Guess() { return <input aria-label="Guess the player" data-lineup-guess-input="" />; }
    const session={accountId:owner,saveScope:'a'.repeat(64),result:null};
    mockFetch.mockResolvedValueOnce(Response.json(session));
    await act(async()=>{root.render(<AccountLineupGate lineupId={id} initiallyGuest={false}><Guess/></AccountLineupGate>);});
    const input=host.querySelector('input');
    expect(input).not.toBeNull();
    const tap = () => input?.dispatchEvent(new Event('pointerdown',{bubbles:true}));
    tap();
    window.dispatchEvent(new Event('blur'));
    tap();
    let reply!: (response: Response) => void;
    mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{reply=resolve;}));
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[hidden]')).toBeNull();
    expect(host.querySelector('input')).toBe(input);
    input?.focus();
    await act(async()=>{reply(Response.json(session));});
    expect(document.activeElement).toBe(input);
  });
  it('clears the guest warning after a failed focus check recovers',async()=>{
    await act(async()=>{
      root.render(<AccountLineupGate lineupId={id} initiallyGuest><input data-lineup-guess-input=""/></AccountLineupGate>);
    });
    host.querySelector('input')?.focus();
    mockFetch.mockRejectedValueOnce(new Error('offline'));
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(host.textContent).toContain('Account check unavailable');
    mockFetch.mockResolvedValueOnce(Response.json({accountId:null,saveScope:'guest',result:null}));
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(host.textContent).not.toContain('Account check unavailable');
  });
  it('keeps the board hidden when returning from an actual departure with the guess field focused',async()=>{
    const session={accountId:owner,saveScope:'a'.repeat(64),result:null};
    mockFetch.mockResolvedValueOnce(Response.json(session));
    await act(async()=>{
      root.render(<AccountLineupGate lineupId={id} initiallyGuest={false}><input data-lineup-guess-input=""/></AccountLineupGate>);
    });
    host.querySelector('input')?.focus();
    let reply!: (response: Response) => void;
    mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{reply=resolve;}));
    await act(async()=>{window.dispatchEvent(new Event('blur'));window.dispatchEvent(new Event('focus'));});
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[hidden]')).not.toBeNull();
    expect(host.textContent).toContain('Opening your game');
    await act(async()=>{reply(Response.json(session));});
    expect(host.querySelector('[hidden]')).toBeNull();
  });
  it('shares a pending verification across focus and visibility events',async()=>{
    const session={accountId:owner,saveScope:'a'.repeat(64),result:null};
    mockFetch.mockResolvedValueOnce(Response.json(session));
    await act(async()=>{root.render(<AccountLineupGate lineupId={id} initiallyGuest={false}><Game/></AccountLineupGate>);});
    let reply!: (response: Response) => void;
    mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{reply=resolve;}));
    await act(async()=>{
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(false);
    expect(host.querySelector('[hidden]')).not.toBeNull();
    await act(async()=>{reply(Response.json(session));});
    expect(host.querySelector('[hidden]')).toBeNull();
  });
  it('verifies a new focus after blur and ignores a cancelled response',async()=>{
    let stale!: (response: Response) => void;
    mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{stale=resolve;}));
    await act(async()=>{root.render(<AccountLineupGate lineupId={id} initiallyGuest={false}><Game/></AccountLineupGate>);});
    mockFetch.mockResolvedValueOnce(Response.json({accountId:other,saveScope:'b'.repeat(64),result:null}));
    await act(async()=>{
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    await act(async()=>{stale(Response.json({accountId:owner,saveScope:'a'.repeat(64),result}));});
    expect(host.textContent).not.toContain('Favorite Mets');
    expect(host.textContent).toContain('Account game');
  });
  it('restarts pending verification when the connection returns',async()=>{
    mockFetch.mockImplementationOnce(()=>new Promise(()=>{}));
    await act(async()=>{root.render(<AccountLineupGate lineupId={id} initiallyGuest={false}><Game/></AccountLineupGate>);});
    mockFetch.mockResolvedValueOnce(Response.json({accountId:owner,saveScope:'a'.repeat(64),result:null}));
    await act(async()=>{window.dispatchEvent(new Event('online'));});
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(host.querySelector('[hidden]')).toBeNull();
    expect(host.textContent).toContain('Account game');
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
  function Renderer(){const ctx=useAccountLineupContext();return <p>{ctx?.primaryCheckpoint?'Checkpoint revision '+ctx.primaryCheckpoint.revision:ctx?.result?'Completed score':'Fresh game'}</p>;}
  function installLock(){
    const request=vi.fn(async(_name:string,_options:unknown,callback:()=>Promise<unknown>)=>callback());
    Object.defineProperty(navigator,'locks',{configurable:true,value:{request}});
    return request;
  }
  afterEach(()=>{Reflect.deleteProperty(navigator,'locks');});
  it('loads active metadata without fetching progression before the gameplay lock, and refreshes remote revisions',async()=>{
    const lock=installLock();
    mockFetch.mockResolvedValueOnce(Response.json(metadata));
    await act(async()=>{root.render(<AccountLineupGate lineupId={daily} initiallyGuest={false}><Renderer/></AccountLineupGate>);});
    expect(host.textContent).toContain('Checkpoint revision 1');
    expect(lock).not.toHaveBeenCalled();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    mockFetch.mockResolvedValueOnce(Response.json({...metadata,primaryCheckpoint:{...metadata.primaryCheckpoint,revision:2}}));
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(host.textContent).toContain('Checkpoint revision 2');
    mockFetch.mockResolvedValueOnce(Response.json({accountId:other,saveScope:'b'.repeat(64),result:null}));
    await act(async()=>{window.dispatchEvent(new Event('focus'));});
    expect(host.textContent).toContain('Fresh game');
    expect(host.textContent).not.toContain('Checkpoint revision');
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
  it('renders an explicit expired state without a bootstrap or a restart',async()=>{
    mockFetch.mockResolvedValueOnce(Response.json({...metadata,primaryCheckpoint:{...metadata.primaryCheckpoint,kind:'expired'}}));
    await act(async()=>{root.render(<AccountLineupGate lineupId={daily} initiallyGuest={false}><Renderer/></AccountLineupGate>);});
    expect(host.textContent).toContain('Game expired');expect(host.textContent).not.toContain('Fresh game');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
  it('does not render an empty game when a known checkpoint cannot be restored',async()=>{
    installLock();
    mockFetch.mockResolvedValueOnce(Response.json({...metadata,primaryCheckpoint:{...metadata.primaryCheckpoint,kind:'terminal',revision:9}})).mockResolvedValueOnce(Response.json({kind:'missing',lineupId:daily}));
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

it('explicit recovery remounts only after the verified response, even for the same observed revision',async()=>{
  let mounts=0;let refresh:(()=>void)|null=null;
  function Session(){refresh=useAccountLineupRefresh();React.useEffect(()=>{mounts++;},[]);return <p>Recovered session</p>;}
  const state={accountId:owner,saveScope:'a'.repeat(64),result:null,customCheckpoint:{attemptId:attempt,revision:1}};
  mockFetch.mockResolvedValueOnce(Response.json(state));
  await act(async()=>{root.render(<AccountLineupGate lineupId={id} initiallyGuest={false}><Session/></AccountLineupGate>);});
  expect(mounts).toBe(1);
  let finish!:(response:Response)=>void;
  mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  await act(async()=>{refresh?.();});
  expect(mounts).toBe(1);expect(host.querySelector('[inert]')).not.toBeNull();
  await act(async()=>{finish(Response.json(state));});
  expect(mounts).toBe(2);expect(host.querySelector('[inert]')).toBeNull();
});

describe('foreground gameplay controls', () => {
  const session = {accountId:owner,saveScope:'a'.repeat(64),result:null};
  async function mount(lineupId = id) {
    mockFetch.mockResolvedValueOnce(Response.json(session));
    await act(async () => {
      root.render(<AccountLineupGate lineupId={lineupId} initiallyGuest={false}>
        <div data-active-lineup="">
          <button><span>Hint</span></button><summary>Leaderboard</summary>
          <label><span>Reveal</span><input type="checkbox" /></label>
          <button disabled>Submit</button>
        </div>
        <button className="outside">Other</button>
      </AccountLineupGate>);
    });
    let reply!: (response: Response) => void;
    mockFetch.mockImplementationOnce(() => new Promise(resolve => { reply = resolve; }));
    return async (response: Response) => act(async () => { reply(response); });
  }
  const tap = (selector: string) => host.querySelector(selector)!.dispatchEvent(new Event('pointerdown',{bubbles:true}));
  const signal = (name: string) => window.dispatchEvent(new Event(name));
  it.each([id,'daily-2026-12-24-editorial-abcdef01'])('keeps controls usable while rechecking %s', async lineupId => {
    const finish = await mount(lineupId);
    const button = host.querySelector('button')!;
    const click = vi.fn();
    button.addEventListener('click', click);
    await act(async () => { signal('blur'); tap('button span'); signal('focus'); signal('focus'); });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(button.closest('[hidden],[inert]')).toBeNull();
    expect(click).not.toHaveBeenCalled();
    button.click();
    await finish(Response.json(session));
    expect(host.querySelector('button')).toBe(button);
    expect(click).toHaveBeenCalledTimes(1);
  });
  it.each(['summary','label span','input'])('clears the prior board on account change after tapping %s', async selector => {
    const finish = await mount();
    const target = host.querySelector(selector)!;
    await act(async () => { tap(selector); signal('focus'); });
    expect(target.closest('[hidden],[inert]')).toBeNull();
    await finish(Response.json({accountId:other,saveScope:'b'.repeat(64),result:null}));
    expect(target.isConnected).toBe(false);
  });
  it.each(['disabled','outside','blur','cancel','expired','unmounted','pagehide','online','clicked'])(
    'blocks stale or unrelated touches during verification (%s)', async reason => {
      const finish = await mount();
      const button = host.querySelector('button')!;
      await act(async () => {
        tap('button');
        if (reason === 'disabled') tap('button:disabled');
        if (reason === 'outside') tap('.outside');
        if (reason === 'cancel') button.dispatchEvent(new Event('pointercancel',{bubbles:true}));
        if (reason === 'clicked') button.click();
        if (reason === 'expired') vi.spyOn(performance,'now').mockReturnValue(performance.now()+1000);
        if (reason === 'unmounted') button.remove();
        if (reason === 'blur' || reason === 'pagehide' || reason === 'online') signal(reason);
        signal('focus');
      });
      expect(host.querySelector('[hidden][inert]')).not.toBeNull();
      await finish(Response.json(session));
      expect(host.querySelector('[hidden]')).toBeNull();
    });
  it('fails closed if an in-place check fails', async () => {
    const finish = await mount();
    await act(async () => { tap('button'); signal('focus'); });
    await finish(new Response(null,{status:503}));
    expect(host.querySelector('[data-active-lineup]')).toBeNull();
    expect(host.textContent).toContain('Could not verify your saved game');
  });
});

it('delivers each enabled at-bat action just once during an incidental focus check', async () => {
  const session = {accountId:owner,saveScope:'a'.repeat(64),result:null};
  mockFetch.mockResolvedValueOnce(Response.json(session));
  const submit = vi.fn(), giveUp = vi.fn(), advance = vi.fn(), select = vi.fn();
  const card = (mode: 'search' | 'ready' | 'next' | 'finish') => {
    const terminal = mode === 'next' || mode === 'finish';
    return <AccountLineupGate lineupId={id} initiallyGuest={false}>
      <div data-active-lineup="">
        <AtBatCard atBat={{pitchNumber:1,initials:'AB'}} rulesetVersion="points-v4"
          state={{query:'Fixture',selectedPlayerId:mode === 'search' ? null : 'fixture',
            revealCount:0,revealedHints:[],strikeCount:0,reveal:null,
            submittedResult:terminal ? {kind:'strikeout',outcome:'K',source:'strikeout',strikeCount:3,revealedCount:0} : null}}
          terminalAwardedPoints={terminal ? 0 : null} requestPending={false} giveUpPending={false}
          nextActionLabel={mode === 'finish' ? 'View results' : 'Next At Bat'}
          comparison={{status:'idle'}} requestError={null} onQueryChange={vi.fn()}
          onSelectPlayer={select} onRevealHint={vi.fn()} onSubmit={submit} onGiveUp={giveUp} onNextPitch={advance}/>
      </div>
    </AccountLineupGate>;
  };
  mockFetch.mockResolvedValueOnce(Response.json({results:[{playerId:'fixture',displayName:'Fixture'}]}));
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
  try {
    await act(async () => { root.render(card('search')); });
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
  } finally { vi.useRealTimers(); }
  let reply!: (response:Response) => void;
  mockFetch.mockImplementationOnce(() => new Promise(resolve => { reply = resolve; }));
  async function tap(selector:string) {
    const target = host.querySelector<HTMLElement>(selector)!;
    await act(async () => {
      target.dispatchEvent(new Event('pointerdown',{bubbles:true}));
      window.dispatchEvent(new Event('focus'));
    });
    expect(target.closest('[hidden],[inert]')).toBeNull();
    await act(async () => { target.click(); });
  }
  await tap('.result-option span');
  expect(select).toHaveBeenCalledTimes(1);
  await act(async () => { root.render(card('ready')); });
  await tap('.refined-guess-bar button');
  await tap('.button-give-up');
  await tap('.refined-give-up-buttons .button-secondary');
  expect(giveUp).not.toHaveBeenCalled();
  await tap('.button-give-up');
  await tap('.give-up-confirmation-yes');
  await act(async () => { root.render(card('next')); });
  await tap('.button-next-at-bat');
  await act(async () => { root.render(card('finish')); });
  await tap('.button-next-at-bat');
  await act(async () => { reply(Response.json(session)); });
  expect(submit).toHaveBeenCalledTimes(1);
  expect(giveUp).toHaveBeenCalledTimes(1);
  expect(advance).toHaveBeenCalledTimes(2);
  expect(mockFetch).toHaveBeenCalledTimes(3); // Opening, search, one coalesced check.
});
