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
