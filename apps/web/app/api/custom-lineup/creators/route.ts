import { type NextRequest, NextResponse } from 'next/server';
import { readCustomNineJsonBody } from '../../../customNineHintHttp';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
import { isCustomLineupCreatorAttributionEnabled } from '../../../serverCustomLineupV2CreatorAttribution';
import { gameUsernamesEnabled, publicCreators } from '../../../serverGameCreators';

const customId=/^custom-lineup-v2-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
function reply(body:Record<string,string>,status=200){
  return NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
}

// Capability URLs remain unlisted. Only look up exact IDs the caller already knows.
export async function POST(request:NextRequest) {
  if(!gameUsernamesEnabled() && !isCustomLineupCreatorAttributionEnabled())return reply({},404);
  if(request.headers.get('origin')!==request.nextUrl.origin)return reply({},403);
  if(request.nextUrl.search || request.headers.get('content-type')!=='application/json')return reply({},400);
  let ids:unknown;
  try {ids=await readCustomNineJsonBody(request);} catch {return reply({},400);}
  if(!Array.isArray(ids)||!ids.length||ids.length>50||
    ids.some(id=>typeof id!=='string'||!customId.test(id)))return reply({},400);
  try {return reply(await publicCreators(createServerSupabaseClient(),ids));}
  catch {return reply({},503);}
}
