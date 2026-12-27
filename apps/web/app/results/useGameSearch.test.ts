import {expect,it} from 'vitest';
import {searchGames,type GameSearchItem} from './useGameSearch';
const items:GameSearchItem[]=[
  {key:'a',title:'Daily Nine #245',type:'daily',date:'2026-12-27',score:11,percentile:0},
  {key:'b',title:'NY Lefties',type:'custom',date:'2026-12-25',creator:'Yáakov',score:24.5,percentile:null},
  {key:'c',title:'The Ron Nine',type:'themed',date:'2026-12-26',score:12,percentile:95},
];
it('supports titles, creators, puzzle numbers and dates',()=>{
  for(const term of ['@yaakov','NY YAAKOV','12/25','2026-12-25','Dec 25, 2026']){
    expect(searchGames(items,term,'all','newest')).toEqual(['b']);
  }
  expect(searchGames(items,'245','daily','score')).toEqual(['a']);
  expect(searchGames(items,'ron','themed','oldest')).toEqual(['c']);
  expect(searchGames(items,'ron','custom','newest')).toEqual([]);
});
it('keeps unranked games below zero percentile and handles half points',()=>{
  expect(searchGames(items,'','all','percentile')).toEqual(['c','a','b']);
  expect(searchGames(items,'','all','score')).toEqual(['b','c','a']);
  expect(searchGames(items,'','all','oldest')).toEqual(['b','c','a']);
  expect(searchGames(items,'','all','newest')).toEqual(['a','c','b']);
});
