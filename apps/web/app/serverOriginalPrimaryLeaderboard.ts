import 'server-only';
import { parseCompletionDisplayName } from '@initial-baseball/shared';
import type { DailyPublicPuzzle } from '@initial-baseball/shared';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { createSupabaseDailyNineLeaderboardRepository } from './supabaseDailyNineLeaderboardRepository';
import { formatLeaderboard,hasOwnLeaderboardEntry,type DailyNineLeaderboardView,type LeaderboardIdentity,type DailyNineLeaderboardRepository } from './dailyNineLeaderboardService';
import { automaticDailyLeaderboardCutover,dailyLeaderboardNamingPaused } from './dailyAnonymousLeaderboardPolicy';
import { isOriginalPrimaryPuzzleId } from './originalPrimaryReplayIdentity';

type Card={status:'active'|'completed';puzzle:Pick<DailyPublicPuzzle,'id'|'puzzleDate'|'puzzleNumber'>;comparisonResultId:string};
type Request={kind:'read'}|{kind:'submit';displayName:unknown};
type Result={ok:true;value:DailyNineLeaderboardView}|{ok:false;error:'invalid_request'|'not_eligible'|'name_conflict'};
/** Card must come from the request-scoped verified cookie/Auth/ledger reader.
 * Never called with a client-selected result ID. */
export async function readOrNameOriginalPrimaryLeaderboard(card:Card,request:Request,
  repository:DailyNineLeaderboardRepository=createSupabaseDailyNineLeaderboardRepository(createServerSupabaseClient()),
  env:Record<string,string|undefined>=process.env):Promise<Result> {
  const {id:puzzleId,puzzleDate,puzzleNumber}=card.puzzle;
  const submissionId=card.comparisonResultId;
  if (!isOriginalPrimaryPuzzleId(puzzleDate,puzzleId) ||
    !/^original-primary-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(submissionId))
    return {ok:false,error:'not_eligible'};
  const identity:LeaderboardIdentity={puzzleId,puzzleDate,puzzleNumber,rulesetVersion:'points-v4'};
  const automatic=automaticDailyLeaderboardCutover(puzzleDate,env)!==null;
  const namingPaused=dailyLeaderboardNamingPaused(puzzleDate,env);
  let ownId:string|null=null;
  if (card.status==='completed') {
    const result=await repository.findCompletion(submissionId);
    if (!result || result.submissionId!==submissionId || result.puzzleId!==puzzleId ||
      result.puzzleDate!==puzzleDate || result.puzzleNumber!==puzzleNumber || result.rulesetVersion!=='points-v4')
      return {ok:false,error:'not_eligible'};
    ownId=submissionId;
  }
  if (request.kind==='submit') {
    const name=parseCompletionDisplayName(request.displayName);
    if (!name.ok) return {ok:false,error:'invalid_request'};
    if (!ownId || namingPaused || !automatic ||
      !hasOwnLeaderboardEntry(await repository.read(identity,ownId))) return {ok:false,error:'not_eligible'};
    if (await repository.insertName(ownId,name.displayName)==='conflict') return {ok:false,error:'name_conflict'};
  }
  return {ok:true,value:formatLeaderboard(await repository.read(identity,ownId),automatic,namingPaused)};
}
