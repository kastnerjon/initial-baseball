import {createHash} from 'node:crypto';
import {NextRequest,NextResponse} from 'next/server';
import {creatorAuthClient,creatorAuthConfiguration,creatorAuthResponse,verifiedCreatorAccount} from '../../../serverCreatorAccountAuth';
import {createServerSupabaseClient} from '../../../serverSupabaseClient';
import {projectCreatorReport} from '../../../serverCreatorReport';

export const dynamic='force-dynamic';
const id=/^custom-lineup-v2-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fail=(status:number)=>creatorAuthResponse(NextResponse.json({error:'unavailable'},{status}));

export async function GET(request:NextRequest){
  const config=creatorAuthConfiguration(request);
  const puzzle=request.headers.get('x-creator-lineup');
  const expected=request.headers.get('x-creator-context');
  if(!config||request.nextUrl.search||!puzzle||!id.test(puzzle)||!expected||
    process.env.CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED!=='true'||
    process.env.CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED!=='true')return fail(404);
  const auth=creatorAuthClient(request,config);
  try{
    const account=await verifiedCreatorAccount(auth.client);
    if(!account)return auth.finish(fail(401));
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
    return auth.finish(creatorAuthResponse(NextResponse.json(projectCreatorReport(data))));
  }catch{return auth.finish(fail(503));}
}
