import {describe,it,expect,vi} from 'vitest';
import {readOrNameOriginalPrimaryLeaderboard} from './serverOriginalPrimaryLeaderboard';
import type {DailyNineLeaderboardRepository} from './dailyNineLeaderboardService';
vi.mock('server-only',()=>({}));
vi.mock('./serverSupabaseClient',()=>({createServerSupabaseClient:()=>{throw Error('unexpected real client');}}));
const puzzle={id:'daily-2026-12-23-editorial-abcdef01',puzzleDate:'2026-12-23',puzzleNumber:242};
const id='original-primary-3f3adba3-1405-4ffd-9cb9-082146a47814';
const card={puzzle,status:'completed' as const,comparisonResultId:id};
const env={DAILY_ANONYMOUS_LEADERBOARD_FROM:'2026-12-23'};
function repo(){
  return {findCompletion:vi.fn<DailyNineLeaderboardRepository['findCompletion']>().mockResolvedValue({
    puzzleId:puzzle.id,puzzleDate:puzzle.puzzleDate,puzzleNumber:puzzle.puzzleNumber,rulesetVersion:'points-v4',submissionId:id,
  }),read:vi.fn<DailyNineLeaderboardRepository['read']>().mockResolvedValue([{displayName:'Anonymous',points:20,rank:1,isOwnEntry:true,totalEntries:1,hasStoredName:false}]),
    insertName:vi.fn<DailyNineLeaderboardRepository['insertName']>().mockResolvedValue('created')};
}
describe('verified Primary rank and optional naming',()=>{
  it('requires a matching completed attempt for naming',async()=>{
    const db=repo();
    expect((await readOrNameOriginalPrimaryLeaderboard({...card,status:'active'},{kind:'submit',displayName:'Fan'},db,env)).ok).toBe(false);
    expect(db.insertName).not.toHaveBeenCalled();
    expect((await readOrNameOriginalPrimaryLeaderboard(card,{kind:'submit',displayName:'Fan'},db,env)).ok).toBe(true);
    expect(db.insertName).toHaveBeenCalledExactlyOnceWith(id,'Fan');
  });
  it('rejects ineligible results, mismatched completion identity and paused names',async()=>{
    const db=repo();
    db.read.mockResolvedValue([]);
    expect((await readOrNameOriginalPrimaryLeaderboard(card,{kind:'submit',displayName:'Fan'},db,env)).ok).toBe(false);
    expect((await readOrNameOriginalPrimaryLeaderboard(card,{kind:'submit',displayName:'Fan'},db,{...env,DAILY_ANONYMOUS_LEADERBOARD_READ_ROLLBACK:'true'})).ok).toBe(false);
    db.findCompletion.mockResolvedValue(null);
    expect((await readOrNameOriginalPrimaryLeaderboard(card,{kind:'read'},db,env)).ok).toBe(false);
    expect(db.insertName).not.toHaveBeenCalled();
  });
});
