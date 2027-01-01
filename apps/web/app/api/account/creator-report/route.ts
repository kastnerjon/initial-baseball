import {createHash} from 'node:crypto';
import {NextRequest,NextResponse} from 'next/server';
import {creatorAuthClient,creatorAuthConfiguration,creatorAuthResponse,inspectCreatorAccountSession,
  sameOriginPost} from '../../../serverCreatorAccountAuth';
import {createServerSupabaseClient} from '../../../serverSupabaseClient';
import {isCustomLineupV2CompetitiveReadEnabled} from '../../../serverCustomLineupV2CompetitiveRead';
import {creatorDeletionEnabled,managementContext,retireCreatorLineup} from '../../../serverCreatorLineupManagement';
import {hasUnexpectedCustomNinePostBody} from '../../../customNineAttemptRequestBody';
import {projectCreatorReport} from '../../../serverCreatorReport';

export const dynamic='force-dynamic';
const id=/^custom-lineup-v2-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fail=(status:number)=>creatorAuthResponse(NextResponse.json({error:'unavailable'},{status}));

export async function GET(request:NextRequest){
  const config=creatorAuthConfiguration(request);
  const puzzle=request.headers.get('x-creator-lineup');
  const expected=request.headers.get('x-creator-context');
  if(!config||request.nextUrl.search||!puzzle||!id.test(puzzle)||!expected||
    !isCustomLineupV2CompetitiveReadEnabled())return fail(404);
  const auth=creatorAuthClient(request,config);
  try{
    const account=await inspectCreatorAccountSession(auth.client);
    if(account.kind==='unavailable')return auth.finish(fail(503));
    if(account.kind!=='verified')return auth.finish(fail(401));
    const scope=createHash('sha256').update('initial-baseball:my-creations:v1:'+account.id).digest('hex');
    // Without the results gate the game has no client account context.
    // A session-only read still requires verified ownership of this exact lineup.
    const sessionOnly=expected==='page'||(expected==='session' && process.env.ACCOUNT_GAME_RESULTS_ENABLED!=='true');
    if(!sessionOnly && expected!==scope && expected!==account.id)return auth.finish(fail(409));
    // Only the independently verified session supplies the SQL owner predicate.
    const {data,error}=await createServerSupabaseClient().rpc('custom_creator_report_v1',{
      p_puzzle_id:puzzle,p_owner:account.id,
    });
    if(error)return auth.finish(fail(503));
    if(!data)return auth.finish(fail(404));
    const response=creatorAuthResponse(NextResponse.json(projectCreatorReport(data)));
    if(expected==='page' && creatorDeletionEnabled()){
      response.headers.set('x-creator-management',managementContext(account.id,puzzle));
    }
    return auth.finish(response);
  }catch{return auth.finish(fail(503));}
}

export async function POST(request:NextRequest){
  if(!creatorDeletionEnabled())return fail(404);
  const config=creatorAuthConfiguration(request);
  const puzzle=request.headers.get('x-creator-lineup');
  if(!config || !puzzle || !id.test(puzzle))return fail(404);
  const site=request.headers.get('sec-fetch-site');
  if(!sameOriginPost(request) || (site!==null && site!=='same-origin'))return fail(403);
  const expected=request.headers.get('x-creator-management');
  if(request.headers.get('x-creator-action')!=='delete' || !expected || !/^[a-f0-9]{64}$/.test(expected))return fail(400);
  try {
    if(await hasUnexpectedCustomNinePostBody(request))return fail(400);
  } catch {return fail(400);}
  const auth=creatorAuthClient(request,config);
  try {
    const account=await inspectCreatorAccountSession(auth.client);
    if(account.kind==='unavailable')return auth.finish(fail(503));
    if(account.kind!=='verified')return auth.finish(fail(401));
    if(expected!==managementContext(account.id,puzzle))return auth.finish(fail(409));
    const result=await retireCreatorLineup(account.id,puzzle);
    if(result==='missing')return auth.finish(fail(404));
    return auth.finish(creatorAuthResponse(NextResponse.json({deleted:true})));
  } catch {return auth.finish(fail(503));}
}
