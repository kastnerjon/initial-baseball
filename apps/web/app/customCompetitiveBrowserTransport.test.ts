import {expect,it,vi} from 'vitest';
import {readCustomCompetitiveSnapshot} from './customCompetitiveBrowserTransport';
const ID='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const fixture={atBatCount:1,ownPoints:4,ownRank:1,ownDisplayName:null,eligibleCount:1,buckets:[],
  leaderboard:[{rank:1,points:4,displayName:null,isSelf:true}]};
it('reads only the signed attempt snapshot with no request body or exposed credential',async()=>{
 const fetcher=vi.fn(async()=>Response.json(fixture));
 expect(await readCustomCompetitiveSnapshot(ID,undefined,fetcher)).toEqual(fixture);
 expect(fetcher).toHaveBeenCalledWith('/api/custom-lineup/challenges/'+ID+'/attempt/comparison',
  {method:'POST',credentials:'same-origin',cache:'no-store',referrerPolicy:'no-referrer'});
});
it('rejects invalid ID, failed or malformed responses',async()=>{
 const fetcher=vi.fn(async()=>Response.json({error:'invalid_credential'},{status:403}));
 await expect(readCustomCompetitiveSnapshot('daily-1',undefined,fetcher)).rejects.toThrow();
 expect(fetcher).not.toHaveBeenCalled();
 await expect(readCustomCompetitiveSnapshot(ID,undefined,fetcher)).rejects.toThrow();
 await expect(readCustomCompetitiveSnapshot(ID,undefined,async()=>Response.json({...fixture,secret:'x'}))).rejects.toThrow();
});
