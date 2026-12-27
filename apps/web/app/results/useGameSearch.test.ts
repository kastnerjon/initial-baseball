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
it('distinguishes a numbered puzzle and a complete calendar day from substrings',()=>{
  for(const q of ['#12','Dec 2, 2026','12/2','12/25/2025','#24'])
    expect(searchGames(items,q,'all','newest')).toEqual([]);
  expect(searchGames(items,'Daily Nine #245','all','newest')).toEqual(['a']);
});
it('orders account replays by completion but searches the puzzle date',()=>{
  const replay={...items[0]!,date:'2020-04-01',recordedAt:'2026-12-31T10:00:00Z'};
  expect(searchGames([items[1]!,replay],'','all','newest')).toEqual(['a','b']);
  expect(searchGames([items[1]!,replay],'Apr 1','all','oldest')).toEqual(['a']);
});
