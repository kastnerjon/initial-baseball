import {describe,expect,it} from 'vitest';
import {createCustomCompetitivePresentation} from './customCompetitivePresentation';
import {createFinalDistributionModel} from './dailyScoreDistributionModels';
import type {CustomCompetitiveSnapshot} from './customCompetitiveSnapshot';

function fixture(n:number):CustomCompetitiveSnapshot{
 return {atBatCount:n,ownPoints:n*2,ownRank:2,ownDisplayName:null,eligibleCount:3,
  buckets:[{pitchNumber:0,points:n*2,count:1},{pitchNumber:0,points:n*4,count:1},
    ...Array.from({length:n},(_,i)=>[{pitchNumber:i+1,points:2,count:1},{pitchNumber:i+1,points:4,count:1}]).flat()],
  leaderboard:[{rank:1,points:n*4,displayName:'Peer',isSelf:false},
    {rank:2,points:n*2,displayName:null,isSelf:true},{rank:2,points:n*2,displayName:null,isSelf:false}]};
}
describe('Custom results reuse the variable-length score distribution',()=>{
 it.each([1,3,5,9,10])('uses exact N=%i, ties and own exclusion',n=>{
   const {completed,comparisons}=createCustomCompetitivePresentation(fixture(n),n,n*2);
   expect(completed).toMatchObject({status:'success',completedGameCount:2,averageTotalPoints:3*n,
     strictLowerFinishRate:0,inclusiveFinishPercentile:0.5});
   expect(Object.keys(comparisons)).toHaveLength(n);
   expect(comparisons[n]).toMatchObject({averagePoints:3,resolvedAtBatCount:2});
   const model=createFinalDistributionModel(completed,n);
   expect(model).toMatchObject({status:'ready',max:4*n,markerIndex:4*n});
   expect(model.bins).toHaveLength(8*n+1);
 });
 it('keeps the no-peer result empty and rejects inconsistent totals or own score',()=>{
   const f=fixture(3);
   const only={...f,ownRank:1,eligibleCount:1,buckets:[],leaderboard:[{...f.leaderboard[1]!,rank:1}]};
   expect(createCustomCompetitivePresentation(only,3,6).completed).toMatchObject({
     completedGameCount:0,averageTotalPoints:null,inclusiveFinishPercentile:null});
   expect(()=>createCustomCompetitivePresentation(f,3,7)).toThrow();
   expect(()=>createCustomCompetitivePresentation(f,4,6)).toThrow();
   expect(()=>createCustomCompetitivePresentation({...f,buckets:f.buckets.map(b=>b.pitchNumber===1&&b.points===2?{...b,points:1}:b)},3,6)).toThrow();
 });
});
