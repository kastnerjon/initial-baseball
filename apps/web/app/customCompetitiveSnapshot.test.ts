import { describe,expect,it } from 'vitest';
import { decodeCustomActiveComparison, decodeCustomCompetitiveSnapshot } from './customCompetitiveSnapshot';

const own={rank:2,points:2,displayName:null,isSelf:true};
const peer={rank:1,points:4,displayName:'Guest',isSelf:false};
const base={
  atBatCount:1,ownPoints:2,ownRank:2,ownDisplayName:null,eligibleCount:2,
  buckets:[{pitchNumber:0,points:4,count:1},{pitchNumber:1,points:4,count:1}],
  leaderboard:[peer,own],
};
describe('private Custom competitive aggregate decoder',()=>{
  it('preserves self exclusion, display consent and score rank',()=>{
    expect(decodeCustomCompetitiveSnapshot(base)).toEqual(base);
    const only={...base,eligibleCount:1,ownRank:1,buckets:[],
      leaderboard:[{...own,rank:1}]};
    expect(decodeCustomCompetitiveSnapshot(only)).toEqual(only);
  });
  it('accepts tied ranks and bounded top 50 without an own row',()=>{
    const tied={...base,ownPoints:4,ownRank:1,leaderboard:[peer,{...own,rank:1,points:4}]};
    expect(decodeCustomCompetitiveSnapshot(tied)).toEqual(tied);
    const large={...base,eligibleCount:51,ownRank:51,
      buckets:base.buckets.map(b=>({...b,count:50})),
      leaderboard:Array.from({length:50},()=>peer)};
    expect(decodeCustomCompetitiveSnapshot(large)).toEqual(large);
  });
  it('rejects corrupt populations, leaked fields, mismatched ranks and malformed names',()=>{
    for(const raw of [
      {...base,atBatCount:11}, {...base,ownRank:1},
      {...base,buckets:[]}, {...base,buckets:[...base.buckets,base.buckets[0]]},
      {...base,buckets:[base.buckets[0],{...base.buckets[1],points:4.5}]},
      {...base,leaderboard:[own,peer]}, {...base,leaderboard:[peer,{...own,isSelf:false}]},
      {...base,leaderboard:[{...peer,displayName:''},own]},
      {...base,leaderboard:[{...peer,submissionId:'private'},own]},
      {...base,ownDisplayName:'Not Stored'}, {...base,attemptId:'private'},
    ]) expect(()=>decodeCustomCompetitiveSnapshot(raw)).toThrow();
  });
});

describe('active Custom competitive projection', () => {
  it('shows only the exact eligible peer cohort including a genuine empty population', () => {
    const active = { atBatCount: 1, peerCount: 1, buckets: base.buckets, leaderboard: [peer] };
    expect(decodeCustomActiveComparison(active)).toEqual(active);
    expect(decodeCustomActiveComparison({ ...active, peerCount: 0, buckets: [], leaderboard: [] }).peerCount).toBe(0);
    expect(() => decodeCustomActiveComparison({ ...active, ownPoints: 2 })).toThrow();
    expect(() => decodeCustomActiveComparison({ ...active, leaderboard: [{ ...peer, isSelf: true }] })).toThrow();
    expect(() => decodeCustomActiveComparison({ ...active, leaderboard: [{ ...peer, rank: 2 }] })).toThrow();
  });
});
