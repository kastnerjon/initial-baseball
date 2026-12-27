// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it} from 'vitest';
import {CompletedBoxScore} from './CompletedBoxScore';
import {scoreBars} from '../atBatBars';
import {projectCreatorReport} from '../serverCreatorReport';
import {vi} from 'vitest';
vi.mock('server-only',()=>({}));
vi.mock('../canonicalDailyPlayerLookup',()=>({getCanonicalDailyPlayer:()=>({displayName:'Player'})}));

const histogram=[1,1,0,0,0,0,0,0,2];
it('rejects invalid totals, incompatible bins and missing samples',()=>{
  for(const h of [undefined,[],[1,1,0,1,0,0,0,0,1],[1,1,0,0,0,0,0,0,1]])expect(scoreBars(h,4)).toBeNull();
  expect(scoreBars(Array(9).fill(0),0)).toBeNull();
});
it('projects only aggregate creator bars without an own score',()=>{
  const report=projectCreatorReport({total:4,players:[{id:'a',average:2.1,histogram}],
    title:'Test',issuedAt:'2026-12-26',average:2.1,leaders:[4,4,0.5,0].map((points,i)=>({points,name:null,rank:[1,1,3,4][i]}))});
  expect(report.players[0]?.chart?.bars.find(b=>b.points===0.5)).toEqual({points:0.5,count:1,selected:false});
  expect(report.players[0]?.chart?.bars.some(b=>b.selected)).toBe(false);
});
it('opens only one row at a time, marks the personal score and suppresses practice',async()=>{
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true,React});
  const host=document.createElement('div');
  const root=createRoot(host);
  const rows=[1,2].map(pitchNumber=>({pitchNumber,player:'AB',revealed:false,accessibleLabel:'AB '+pitchNumber,
    score:'0.5',status:'above' as const,comparison:{average:'2.1',percentile:'50th'},distribution:scoreBars(histogram,4,0.5)}));
  await act(async()=>root.render(<CompletedBoxScore rows={rows} practiceOnly={false}/>));
  const buttons=host.querySelectorAll('button');
  expect(host.querySelector('section')).toBeNull();
  await act(async()=>buttons[0]!.click());
  expect(host.querySelector('[data-own]')?.textContent).toContain('0.5 pts · You25%');
  await act(async()=>buttons[1]!.click());
  expect(host.querySelectorAll('section')).toHaveLength(1);
  expect(buttons[0]?.getAttribute('aria-expanded')).toBe('false');
  await act(async()=>buttons[1]!.click());
  expect(host.querySelector('section')).toBeNull();
  await act(async()=>root.render(<CompletedBoxScore rows={rows} practiceOnly/>));
  expect(host.querySelector('button')).toBeNull();
  await act(async()=>root.unmount());
});
