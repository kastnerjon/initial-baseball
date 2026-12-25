import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_DAILY_HINT_CONFIG, DEFAULT_DAILY_STATS_HINT_CONFIG, type DailyPublicPuzzle } from '@initial-baseball/shared';
import { decodePrimaryAccountResume } from './primaryAccountResume';
import { restorePrimaryAccountGame, restorePrimaryAccountGameOnOwnership } from './restorePrimaryAccountGame';
import { createInitialDailyGameState, createInitialAtBatUiState } from './dailyClientState';
import { resolveDailyTerminalAtBat } from './dailyAtBatResolution';
import type { LoadedSavedDailyGame, SavedDailyGame } from './dailyLocalStorage';
import type { CanonicalRevealViewModel } from './canonicalRevealViewModel';

const id='daily-2026-12-24-editorial-abcdef01',attemptId='907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
const puzzle:DailyPublicPuzzle={id,puzzleDate:'2026-12-24',puzzleNumber:242,status:'published',
  hintConfig:DEFAULT_DAILY_HINT_CONFIG,statsHintConfig:DEFAULT_DAILY_STATS_HINT_CONFIG,
  pitches:Array.from({length:9},(_,i)=>({pitchNumber:i+1,initials:'AB'}))};
const token=(n:string)=>'primary-daily-signed-attempt-v1.'+n+'.signature';
const status={kind:'active' as const,attemptId,revision:1};
const fact={pitchNumber:1,initials:'AB',outcome:'HR' as const,hintsRevealed:0 as const,wrongGuesses:0,resolution:'correct' as const};
const raw={kind:'active',lineupId:id,attemptId,revision:1,progressionToken:token('base'),
  completedAtBats:[fact],strikeCount:0,resolvedNames:['A Batter'],
  hintBundle:{pitchNumber:2,revealedCount:0,hints:['main_decade','teams','position','stats'].map((hintType,i)=>({
    slot:i+1,hintType,hintLabel:'Hint '+(i+1),hintValue:'Current batter hint'})),
    checkpoints:Array.from({length:4},(_,i)=>({revealedCount:i+1,progressionToken:token('hint'+(i+1))}))}};
function active(){const v=decodePrimaryAccountResume(raw,id,status);if(v.kind!=='active')throw Error('expected active');return v;}
const loaded=(savedGame:SavedDailyGame):LoadedSavedDailyGame=>({savedGame,completedAtBatFactsAreNative:true});

describe('verified Primary resume display',()=>{
  it('rebuilds score, batter, names and hint state from server facts on a fresh device',()=>{
    const game=restorePrimaryAccountGame(puzzle,active(),null);
    expect(game.currentPitchIndex).toBe(1);
    expect(game.gameState.points.points).toBe(4);
    expect(game.gameState.completedAtBats).toEqual([fact]);
    expect(game.scorecardAnswers).toEqual({1:'A Batter'});
    expect(game.progressionToken).toBe(raw.progressionToken);
    expect(game.atBatState.revealCount).toBe(0);
  });
  it('retains only a same-browser reissued local hint token, never the local score or stale branch',()=>{
    const resume=active(), base=restorePrimaryAccountGame(puzzle,resume,null);
    const local={...base,progressionToken:token('hint2'),gameState:{...base.gameState,points:{...base.gameState.points,points:999}},
      atBatState:{...base.atBatState,revealCount:4 as const}};
    const restored=restorePrimaryAccountGame(puzzle,resume,loaded(local));
    expect(restored.progressionToken).toBe(token('hint2'));
    expect(restored.atBatState.revealCount).toBe(2);
    expect(restored.atBatState.revealedHints).toHaveLength(2);
    expect(restored.gameState.points.points).toBe(4);
    expect(restorePrimaryAccountGame(puzzle,resume,loaded({...local,progressionToken:token('stale')}))).toEqual(base);
    expect(restorePrimaryAccountGame(puzzle,resume,loaded({...local,gameState:{...local.gameState,completedAtBats:[]}}))).toEqual(base);
  });
  it('preserves an exact pending reveal while rebuilding its authoritative next score',()=>{
    const base=restorePrimaryAccountGame(puzzle,active(),null);
    const start=createInitialDailyGameState(puzzle,'points-v4');
    const result={kind:'correct' as const,outcome:'HR' as const,revealedCount:0 as const,source:'initials' as const};
    const pending=resolveDailyTerminalAtBat({gameState:start,pitch:{pitchNumber:1,player:{initials:'AB'}},
      result,resolution:'correct',wrongGuesses:0,currentPitchIndex:0});
    const local={...base,gameState:start,currentPitchIndex:0,pendingAdvance:{...pending,points:{...pending.points,points:999}},
      atBatState:{...createInitialAtBatUiState(),submittedResult:result,reveal:{displayName:'A Batter'} as CanonicalRevealViewModel}};
    const restored=restorePrimaryAccountGame(puzzle,active(),loaded(local));
    expect(restored.currentPitchIndex).toBe(0);
    expect(restored.atBatState.reveal?.displayName).toBe('A Batter');
    expect(restored.pendingAdvance?.points.points).toBe(4);
    expect(restored.gameState.points.points).toBe(0);
    expect(restorePrimaryAccountGame(puzzle,active(),loaded({...local,progressionToken:token('stale')}))).toEqual(base);
  });
  it('rejects other exact lineups, revisions, attempt, malformed facts, extra answer fields and bad bundles',()=>{
    for(const value of [
      {...raw,lineupId:id+'2'}, {...raw,attemptId:id}, {...raw,revision:0},
      {...raw,resolvedNames:['A Batter','Future batter']}, {...raw,answer:'hidden'},
      {...raw,completedAtBats:[{...fact,pitchNumber:2}]},
      {...raw,hintBundle:{...raw.hintBundle,pitchNumber:3}},
      {...raw,hintBundle:{...raw.hintBundle,checkpoints:[{revealedCount:1,progressionToken:'wrong'}]}},
    ]) expect(()=>decodePrimaryAccountResume(value,id,status)).toThrow();
    expect(()=>restorePrimaryAccountGame({...puzzle,pitches:puzzle.pitches.map(p=>({...p,initials:'ZZ'}))},active(),null)).toThrow();
    expect(decodePrimaryAccountResume({kind:'completed',lineupId:id},id,status)).toEqual({kind:'completed',lineupId:id});
  });
});

describe('restore only under gameplay ownership',()=>{
  const accountId='123e4567-e89b-42d3-a456-426614174099';
  const observed={accountId,saveScope:'a'.repeat(64),result:null,primaryCheckpoint:status,primaryContinuityEnabled:true as const};
  afterEach(()=>vi.unstubAllGlobals());
  function setup(value:unknown) {
    const fetcher=vi.fn(async()=>Response.json(value));
    const request=vi.fn(async(_name:string,_options:unknown,callback:()=>Promise<unknown>)=>callback());
    vi.stubGlobal('fetch',fetcher);vi.stubGlobal('navigator',{locks:{request}});
    return {fetcher,request};
  }
  it('requests a fresh authoritative snapshot after waiting, not captured metadata or newer local scores',async()=>{
    const old=restorePrimaryAccountGame(puzzle,active(),null);
    const second={...fact,pitchNumber:2};
    const next={...raw,revision:2,completedAtBats:[fact,second],resolvedNames:['A Batter','Second Batter'],
      progressionToken:token('new'),hintBundle:{...raw.hintBundle,pitchNumber:3}};
    const {fetcher,request}=setup(next);
    const resumed=await restorePrimaryAccountGameOnOwnership(observed,puzzle,loaded(old),new AbortController().signal,vi.fn());
    expect(resumed?.savedGame.currentPitchIndex).toBe(2);
    expect(resumed?.savedGame.gameState.points.points).toBe(8);
    expect(resumed?.savedGame.progressionToken).toBe(token('new'));
    expect(request).toHaveBeenCalledWith('initial-baseball:primary-game-browser:v1',{mode:'exclusive'},expect.any(Function));
    expect(fetcher).toHaveBeenCalledWith('/api/daily/account-resume',expect.objectContaining({headers:expect.objectContaining({'x-expected-account-id':accountId})}));
  });
  it('accepts first admission during the wait, refuses a vanished known checkpoint, and preserves a genuine missing scope',async()=>{
    const noCheckpoint={accountId,saveScope:observed.saveScope,result:null,primaryContinuityEnabled:true as const};
    const {fetcher}=setup(raw);
    expect((await restorePrimaryAccountGameOnOwnership(noCheckpoint,puzzle,null,new AbortController().signal,vi.fn()))?.savedGame.currentPitchIndex).toBe(1);
    fetcher.mockResolvedValueOnce(Response.json({kind:'missing',lineupId:id}));
    await expect(restorePrimaryAccountGameOnOwnership(observed,puzzle,null,new AbortController().signal,vi.fn())).rejects.toThrow();
    fetcher.mockResolvedValueOnce(Response.json({kind:'missing',lineupId:id}));
    expect(await restorePrimaryAccountGameOnOwnership(noCheckpoint,puzzle,null,new AbortController().signal,vi.fn())).toBeNull();
  });
  it('blocks gameplay on expired/terminal state and cancellation',async()=>{
    const {fetcher}=setup({kind:'expired',lineupId:id});const reload=vi.fn();
    await expect(restorePrimaryAccountGameOnOwnership(observed,puzzle,null,new AbortController().signal,reload)).rejects.toThrow('Game lifecycle changed');
    expect(reload).toHaveBeenCalledTimes(1);
    fetcher.mockResolvedValueOnce(Response.json({kind:'completed',lineupId:id}));
    await expect(restorePrimaryAccountGameOnOwnership(observed,puzzle,null,new AbortController().signal,reload)).rejects.toThrow('Game lifecycle changed');
    expect(reload).toHaveBeenCalledTimes(2);
    const aborted=new AbortController();aborted.abort();
    await expect(restorePrimaryAccountGameOnOwnership(observed,puzzle,null,aborted.signal,reload)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
