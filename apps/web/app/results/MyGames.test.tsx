// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {action, gamePath, library, libraryCompletion, placement, rememberGame, rememberRank, type LibraryGame} from '../gameLibrary';
import {MyGames} from './MyGames';

vi.mock('./useGameCreators', () => ({
  useGameCreators: (ids: string[]) => ({names:Object.fromEntries(ids.map(id => [id, 'Casey'])),pending:false}),
}));

const id='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174099';
const link:LibraryGame={id,date:null,title:'Lefties',at:1,total:9,state:'opened'};
beforeEach(()=>{Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true,React});localStorage.clear();});
afterEach(()=>{vi.restoreAllMocks();localStorage.clear();});
it('tracks link, hint, at-bat and finish without storing a score or accepting a stale tab',()=>{
  rememberGame('one',link);
  expect(action(library('one')[0])).toBe('Play');
  rememberGame('one',{...link,state:'active',at:4});
  rememberGame('one',link);
  expect(action(library('one')[0])).toBe('Resume');
  expect(library('one')[0]?.at).toBe(4);
  rememberGame('one',{...link,state:'complete',at:9});
  rememberGame('one',{...link,state:'active',at:8});
  expect(action(library('one')[0])).toBe('View Results');
  expect(library('one')).toHaveLength(1);
  expect(library(null)).toEqual([]);
  expect(library('two')).toEqual([]);
  rememberRank('one',id,2,23);
  expect(placement('one',id)).toBe('Last seen #2 of 23');
  expect(placement('two',id)).toBeNull();
});
it('derives exact routes and ignores forged or inaccessible storage',()=>{
  expect(gamePath(link)).toBe('/custom/'+id);
  expect(gamePath({...link,id:'daily-2026-12-23-editorial-abcdef12',date:'2026-12-23'},true,'2026-12-24'))
    .toBe('/archive/original/2026-12-23/daily-2026-12-23-editorial-abcdef12');
  localStorage.setItem('ib:my-games:v1:guest',JSON.stringify([{...link,id:'//example.com'},null,{...link,at:10}]));
  expect(library(null)).toEqual([]);
  vi.spyOn(Storage.prototype,'getItem').mockImplementation(()=>{throw new Error('blocked');});
  expect(library(null)).toEqual([]);
});
it('shows only started games once, and hides saved completions and other owners’ games',async()=>{
  const host=document.createElement('div');
  const root=createRoot(host);
  rememberGame('one',link);
  await act(async()=>root.render(<MyGames owner="one"/>));
  expect(host.textContent).not.toContain('Shared With Me');
  expect(host.textContent).toContain('On this device');
  expect(host.querySelector('a')).toBeNull();
  await act(async()=>rememberGame('one',{...link,state:'active',at:3}));
  expect(host.textContent).toContain('At bat 3 of 9');
  expect(host.textContent).toContain('by Casey');
  expect(host.querySelectorAll('a')).toHaveLength(1);
  expect(host.querySelectorAll('.games-progress > span')).toHaveLength(9);
  expect(host.querySelectorAll('.games-progress > [data-complete=true]')).toHaveLength(2);
  expect(host.textContent).toContain('Resume');
  expect(host.querySelector('a')?.getAttribute('href')).toBe('/custom/'+id);
  await act(async()=>root.render(<MyGames owner="one" completed={[id]}/>));
  expect(host.textContent).not.toContain('Lefties');
  await act(async()=>root.render(<MyGames owner="two"/>));
  expect(host.textContent).not.toContain('Lefties');
  act(()=>root.unmount());
});

it('uses the date-pinned live Daily and never routes old games to a different day',()=>{
  const daily={...link,id:'daily-2026-12-23-editorial-abcdef12',date:'2026-12-23'};
  expect(gamePath(daily,false,'2026-12-23')).toBe('/');
  expect(gamePath(daily,false,'2026-12-23',true)).toBe('/daily/main/2026-12-23');
  expect(gamePath(daily,false,'2026-12-24')).toBeNull();
  expect(gamePath(daily,true,'2026-12-22')).toBeNull();
});
it('restores guest rows on returning to a hidden tab after a storage event',async()=>{
  const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');
  const host=document.createElement('div');
  const root=createRoot(host);
  await act(async()=>root.render(<MyGames owner={null}/>));
  await act(async()=>{
    rememberGame(null,{...link,state:'active',total:3});
    window.dispatchEvent(new StorageEvent('storage'));
  });
  expect(host.textContent).not.toContain('Lefties');
  visibility.mockReturnValue('visible');
  await act(async()=>{document.dispatchEvent(new Event('visibilitychange'));});
  expect(host.textContent).toContain('Lefties');
  expect(host.querySelectorAll('.games-progress > span')).toHaveLength(3);
  expect(host.querySelectorAll('.games-progress > [data-complete=true]')).toHaveLength(0);
  act(()=>root.unmount());
});

it('keeps a local finish reachable until the account scorecard arrives',async()=>{
  const host=document.createElement('div');
  const root=createRoot(host);
  const daily={...link,id:'daily-2025-12-23-editorial-abcdef12',date:'2025-12-23',state:'complete' as const};
  rememberGame('one',daily);
  rememberGame('one',{...link,at:9,state:'complete'});
  await act(async()=>root.render(<MyGames owner="one" replay/>));
  expect([...host.querySelectorAll('a')].map(a=>a.getAttribute('href'))).toEqual([
    '/custom/'+id, '/archive/original/2025-12-23/'+daily.id,
  ]);
  expect(host.textContent).toContain('View Results');
  expect(host.querySelector('.games-progress')).toBeNull();
  await act(async()=>root.render(<MyGames owner="one" replay completed={[daily.id,id]}/>));
  expect(host.textContent).not.toContain('Finished on this device');
  act(()=>root.unmount());
});

it('never removes a Daily in progress for a same-ID Classic or old ruleset result',()=>{
  const game={puzzleId:'daily-2026-12-23-editorial-abcdef12',mode:'Classic',rulesetVersion:'points-v4'};
  expect([game,{...game,mode:'Daily',rulesetVersion:'points-v3'}].filter(libraryCompletion)).toEqual([]);
  expect(libraryCompletion({...game,mode:'Daily'})).toBe(true);
  expect(libraryCompletion({...game,mode:'Custom'})).toBe(true);
});
