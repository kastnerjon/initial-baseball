import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AccountGameResult } from './accountGameResultsContract';
vi.mock('server-only', () => ({}));
const mocks = vi.hoisted(() => ({ primary: vi.fn(), custom: vi.fn(), player: vi.fn(), rpc: vi.fn() }));
vi.mock('./serverAuthoritativeOriginalPrimary', () => ({ readMarkedOriginalPrimary: mocks.primary }));
vi.mock('./supabaseCustomLineupV2IssuedReader', () => ({ createSupabaseCustomLineupV2IssuedReader: () => ({ getById: mocks.custom }) }));
vi.mock('./canonicalDailyPlayerLookup', () => ({ getCanonicalDailyPlayer: mocks.player }));
import { readAccountCompletedDetails } from './serverAccountCompletedLineup';
const owner = '123e4567-e89b-42d3-a456-426614174099';
const attempt = '123e4567-e89b-42d3-a456-426614174097';
const custom: AccountGameResult = { resultKey: 'custom_v2:'+attempt, lineupId: 'custom-lineup-v2-'+attempt,
  lineupTitle:'Favorite Mets', lineupNumber:null, lineupDate:null, rulesetVersion:'points-v4',
  recordedAt:'2026-12-22T12:00:00Z', points:4, maximumPoints:4, lineupLength:1, strikeouts:0,
  populationAdmitted:true, strikeLimit:3, atBats:[{pitchNumber:1,initials:'AB',outcome:'HR',hintsRevealed:0,wrongGuesses:0,resolution:'correct',score:4}] };
const daily: AccountGameResult = { ...custom, resultKey:'primary_signed:primary-signed-'+attempt,
  lineupId:'daily-2026-12-22-editorial-abcdef01', lineupTitle:'Daily Nine', lineupNumber:241, lineupDate:'2026-12-22',
  points:36, maximumPoints:36, lineupLength:9, atBats:Array.from({length:9},(_,i)=>({...custom.atBats[0]!,pitchNumber:i+1})) };
const db = { rpc: mocks.rpc } as unknown as SupabaseClient;
const snapshot = { atBatCount:1,ownPoints:4,ownRank:1,ownDisplayName:'Alias',eligibleCount:1,
  buckets:[],leaderboard:[{rank:1,points:4,displayName:'Alias',isSelf:true}] };
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED','true');
  mocks.custom.mockResolvedValue({puzzleId:custom.lineupId,strikeLimit:3,canonicalPlayerIds:['private-id'],
    clueSnapshot:{pitches:[{pitchNumber:1,initials:'AB'}]}});
  mocks.player.mockReturnValue({displayName:'A Batter',fullName:'A Batter'});
  mocks.rpc.mockResolvedValue({data:snapshot,error:null});
  mocks.primary.mockResolvedValue({id:daily.lineupId,puzzleDate:daily.lineupDate,puzzleNumber:daily.lineupNumber,
    pitches:daily.atBats.map(f=>({pitchNumber:f.pitchNumber,player:{initials:f.initials,displayName:'A Batter',fullName:'A Batter'}}))});
});
afterEach(()=>vi.unstubAllEnvs());
describe('exact completed account reveal projection',()=>{
  it('reuses only frozen exact Daily publication and returns names without clues or tokens',async()=>{
    const details = await readAccountCompletedDetails(db,owner,daily);
    expect(details).toEqual({resolvedNames:Array(9).fill('A Batter'),customSnapshot:null});
    expect(mocks.primary).toHaveBeenCalledWith(db,daily.lineupDate,daily.lineupId);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('reads exact Custom completion for the verified owner, not a caller browser key',async()=>{
    expect(await readAccountCompletedDetails(db,owner,custom)).toEqual({resolvedNames:['A Batter'],customSnapshot:snapshot});
    expect(mocks.rpc).toHaveBeenCalledWith('read_account_custom_completed_snapshot_v1',
      {p_account_id:owner,p_challenge_id:custom.lineupId,p_submission_id:attempt});
  });
  it('suppresses names on roster mismatch and rank on private result or inconsistent snapshot',async()=>{
    mocks.custom.mockResolvedValue({puzzleId:custom.lineupId,strikeLimit:3,canonicalPlayerIds:['private-id'],
      clueSnapshot:{pitches:[{pitchNumber:1,initials:'XX'}]}});
    expect(await readAccountCompletedDetails(db,owner,{...custom,populationAdmitted:false})).toEqual({resolvedNames:null,customSnapshot:null});
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValue({data:{...snapshot,ownPoints:3},error:null});
    expect((await readAccountCompletedDetails(db,owner,custom)).customSnapshot).toBeNull();
  });
  it('never reads names for incomplete or inconsistent terminal facts',async()=>{
    expect(await readAccountCompletedDetails(db,owner,{...daily,atBats:daily.atBats.slice(0,8)})).toEqual({resolvedNames:null,customSnapshot:null});
    expect(mocks.primary).not.toHaveBeenCalled();
    expect(mocks.custom).not.toHaveBeenCalled();
  });
});
