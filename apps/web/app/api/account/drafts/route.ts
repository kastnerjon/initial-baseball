import { NextRequest, NextResponse } from 'next/server';
import { creatorAuthClient, creatorAuthConfiguration, creatorAuthResponse, inspectCreatorAccountSession, sameOriginPost } from '../../../serverCreatorAccountAuth';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
import { readDailyResultJsonBody } from '../../../dailyResultRequestBody';
import { isAccountDraftId, isAccountDraftRevision, parseAccountDraftSave } from '../../../accountCustomDraft';
import { accountCustomDraftsEnabled, listAccountCustomDrafts, readAccountCustomDraft, saveAccountCustomDraft, discardAccountCustomDraft } from '../../../serverAccountCustomDrafts';

const fail=(error:string,status:number)=>creatorAuthResponse(NextResponse.json({error},{status}));
async function handle(request:NextRequest,write:boolean):Promise<NextResponse>{
  const config=creatorAuthConfiguration(request);
  if(!config||!accountCustomDraftsEnabled())return fail('not_found',404);
  const query=request.nextUrl.searchParams;
  const id=query.get('id');
  if(write ? query.size!==0 : query.size!==0&&(query.size!==1||!isAccountDraftId(id)))return fail('not_found',404);
  const origin=request.headers.get('origin');
  if(write?!sameOriginPost(request):origin!==null&&origin!==config.origin)return fail('forbidden',403);
  if(write&&request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')return fail('invalid_request',400);
  const auth=creatorAuthClient(request,config);
  const session=await inspectCreatorAccountSession(auth.client);
  if(session.kind==='unavailable')return auth.finish(fail('draft_unavailable',503));
  if(session.kind!=='verified')return auth.finish(fail('authentication_required',401));
  if(request.headers.get('x-expected-account-id')!==session.id)return auth.finish(fail('account_changed',409));
  try{
    if(write){
      const body=await readDailyResultJsonBody(request,12000);
      if(body.ok&&body.value&&typeof body.value==='object'&&!Array.isArray(body.value)){
        const input=body.value as Record<string,unknown>;
        if(input.action==='discard'){
          if(Object.keys(input).length!==3||!isAccountDraftId(input.id)||!isAccountDraftRevision(input.revision))return auth.finish(fail('invalid_request',400));
          const kind=await discardAccountCustomDraft(createServerSupabaseClient(),session.id,input.id,input.revision);
          return auth.finish(kind==='discarded'?NextResponse.json({kind}):fail(kind,kind==='not_found'?404:409));
        }
      }
      const parsed=body.ok?parseAccountDraftSave(body.value):null;
      if(!parsed)return auth.finish(fail('invalid_request',400));
      const result=await saveAccountCustomDraft(createServerSupabaseClient(),session.id,parsed.id,parsed.revision,parsed.payload);
      if(result.kind==='not_found')return auth.finish(fail('not_found',404));
      if(result.kind==='conflict'||result.kind==='limit')return auth.finish(fail(result.kind,409));
      return auth.finish(NextResponse.json(result));
    }
    const db=createServerSupabaseClient();
    if(id!==null){
      const draft=await readAccountCustomDraft(db,session.id,id);
      return auth.finish(draft?NextResponse.json(draft):fail('not_found',404));
    }
    return auth.finish(NextResponse.json(await listAccountCustomDrafts(db,session.id)));
  }catch{return auth.finish(fail('draft_unavailable',503));}
}
export function GET(request:NextRequest){return handle(request,false);}
export function POST(request:NextRequest){return handle(request,true);}
