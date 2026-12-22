import { NextRequest,NextResponse } from 'next/server';
import { validateCustomLineupPuzzleId } from '@initial-baseball/daily';
import { creatorAuthClient,creatorAuthConfiguration,creatorAuthResponse,verifiedCreatorAccount } from '../../../../../serverCreatorAccountAuth';
import { readDailyResultJsonBody } from '../../../../../dailyResultRequestBody';
import { createServerSupabaseClient } from '../../../../../serverSupabaseClient';
import { decodeCustomCreatorAlias,isCustomLineupCreatorAttributionEnabled,readCustomLineupMetadata,setCustomLineupCreatorAlias } from '../../../../../serverCustomLineupV2CreatorAttribution';

type Context={params:Promise<{puzzleId:string}>};
const fail=(error:string,status:number)=>creatorAuthResponse(NextResponse.json({error},{status}));
async function handle(request:NextRequest,context:Context,write:boolean):Promise<NextResponse>{
  if(!isCustomLineupCreatorAttributionEnabled())return fail('not_found',404);
  const config=creatorAuthConfiguration(request);
  if(!config||request.nextUrl.search!=='')return fail('not_found',404);
  const origin=request.headers.get('origin');
  if((write||origin!==null)&&origin!==request.nextUrl.origin)return fail('forbidden',403);
  if(write&&request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')
    return fail('invalid_request',400);
  const {puzzleId}=await context.params;
  try{validateCustomLineupPuzzleId(puzzleId);}catch{return fail('not_found',404);}
  const auth=creatorAuthClient(request,config);
  const account=await verifiedCreatorAccount(auth.client);
  if(!account)return auth.finish(fail('authentication_required',401));
  try{
    if(write){
      const body=await readDailyResultJsonBody(request,1024);
      const parsed=body.ok?decodeCustomCreatorAlias(body.value):null;
      if(!parsed)return auth.finish(fail('invalid_request',400));
      const saved=await setCustomLineupCreatorAlias(createServerSupabaseClient(),puzzleId,account.id,parsed.alias);
      if(!saved)return auth.finish(fail('not_found',404));
      return auth.finish(NextResponse.json({alias:parsed.alias}));
    }
    const metadata=await readCustomLineupMetadata(createServerSupabaseClient(),puzzleId,account.id);
    return metadata===null?auth.finish(fail('not_found',404)):
      auth.finish(NextResponse.json({alias:metadata.creatorAlias}));
  }catch{return auth.finish(fail('attribution_unavailable',503));}
}
export function GET(request:NextRequest,context:Context){return handle(request,context,false);}
export function POST(request:NextRequest,context:Context){return handle(request,context,true);}
