import {describe,it,expect} from 'vitest';
import type {DailyPublicPuzzle} from '@initial-baseball/shared';
import {originalPrimaryLegacyState} from './originalPrimaryLegacyState';
import {getDailyModeStorageKey} from './dailyModeStorage';
import {getDailyCompletedResultStorageKey} from './dailyCompletedResultClient';
const puzzle={id:'daily-2026-12-23-editorial-abcdef01',puzzleDate:'2026-12-23',puzzleNumber:242} as DailyPublicPuzzle;
function memory(){
  const values=new Map<string,string>();
  return {getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value);},
    removeItem:(key:string)=>{values.delete(key);}};
}
describe('legacy Primary admission',()=>{
  it('allows a new authority only when the save, journal and outbox are all missing',()=>{
    const storage=memory();
    expect(originalPrimaryLegacyState(puzzle,storage)).toBe('none');
    const keys=[
      getDailyModeStorageKey(puzzle.puzzleDate,'points-v4',puzzle.id),
      getDailyModeStorageKey(puzzle.puzzleDate,'points-v4'),
      ['initial-baseball:daily-at-bat-attempt:v1','points-v4',puzzle.puzzleDate,encodeURIComponent(puzzle.id)].join(':'),
      getDailyCompletedResultStorageKey({puzzleId:puzzle.id,puzzleDate:puzzle.puzzleDate,rulesetVersion:'points-v4'}),
    ];
    for(const key of keys){
      storage.setItem(key,'malformed but existing');
      expect(originalPrimaryLegacyState(puzzle,storage)).toBe('legacy');
      expect(storage.getItem(key)).toBe('malformed but existing');
      storage.removeItem(key);
    }
    expect(originalPrimaryLegacyState(puzzle,storage)).toBe('none');
  });
  it('does not admit storage failures',()=>{
    expect(originalPrimaryLegacyState(puzzle,null)).toBe('unknown');
    expect(originalPrimaryLegacyState(puzzle,{...memory(),getItem:()=>{throw Error('denied');}})).not.toBe('none');
  });
});
