// @vitest-environment node
import {expect,it} from 'vitest';
import {projectCreatorReport} from '../serverCreatorReport';
import {vi} from 'vitest';
vi.mock('server-only',()=>({}));
vi.mock('../canonicalDailyPlayerLookup',()=>({getCanonicalDailyPlayer:()=>({displayName:'Player'})}));

const histogram=[1,1,0,0,0,0,0,0,2];
it('projects only aggregate creator bars without an own score',()=>{
  const report=projectCreatorReport({total:4,players:[{id:'a',average:2.1,histogram}],
    title:'Test',issuedAt:'2026-12-26',average:2.1,leaders:[4,4,0.5,0].map((points,i)=>({points,name:null,rank:[1,1,3,4][i]}))});
  expect(report.players[0]?.chart?.bars.find(b=>b.points===0.5)).toEqual({points:0.5,count:1,selected:false});
  expect(report.players[0]?.chart?.bars.some(b=>b.selected)).toBe(false);
});
