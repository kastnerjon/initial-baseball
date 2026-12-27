import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  creatorAuthClient, creatorAuthConfiguration, creatorAuthResponse, verifiedCreatorAccount,
} from '../../../serverCreatorAccountAuth';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
import {
  isValidCreatorCreationsCursor, isValidCreatorCreationsSearch, listVerifiedCreatorCreations,
} from '../../../serverCreatorCreationsRead';

const fail = (error: string, status: number) =>
  creatorAuthResponse(NextResponse.json({ error }, { status }));

/** Only the server-verified account may page through its private creator metadata. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const config = creatorAuthConfiguration(request);
  const keys = [...request.nextUrl.searchParams.keys()];
  const cursor = request.nextUrl.searchParams.get('cursor');
  const search = request.nextUrl.searchParams.get('q');
  if (!config || keys.some(key => key !== 'cursor' && key !== 'q') || new Set(keys).size !== keys.length
    || (cursor !== null && !isValidCreatorCreationsCursor(cursor))
    || (search !== null && !isValidCreatorCreationsSearch(search))) {
    return fail('not_found', 404);
  }
  const auth = creatorAuthClient(request, config);
  const account = await verifiedCreatorAccount(auth.client);
  if (!account) return auth.finish(fail('authentication_required', 401));
  const expected=request.headers.get('x-expected-account-id');
  if(expected!==null&&expected!==account.id)return auth.finish(fail('account_changed',409));

  try {
    const db = createServerSupabaseClient();
    const page = await listVerifiedCreatorCreations(
      db, account.id, cursor, search,
    );
    // A presentation continuity marker, never an authorization or database selector.
    const accountScope = createHash('sha256')
      .update('initial-baseball:my-creations:v1:' + account.id).digest('hex');
    let creations = page.creations;
    if (creations.length && process.env.CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED==='true'
      && process.env.CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED==='true') {
      const controller=new AbortController();
      let timer:ReturnType<typeof setTimeout>|undefined;
      try {
        const summary=db.rpc('custom_creator_summaries_v1',{
          p_owner:account.id,p_ids:creations.map(item=>item.puzzleId),
        }).abortSignal(controller.signal);
        const {data,error}=await Promise.race([summary,new Promise<never>((_,reject)=>{
          timer=setTimeout(()=>{
            reject(new Error('Optional statistics timed out'));
            controller.abort();
          },1200);
        })]);
        if(!error && Array.isArray(data)) creations=creations.map(item=>{
          const row=data.find(entry=>entry.id===item.puzzleId);
          if(!row || !Number.isSafeInteger(row.plays)||row.plays<0||
            (row.plays===0?row.average!==null:!Number.isFinite(row.average)))return item;
          return {...item,plays:row.plays,average:row.average};
        });
      } catch { /* Keep saved links available if statistics are offline. */ }
      finally { clearTimeout(timer); }
    }
    return auth.finish(NextResponse.json({ ...page, creations, accountScope }));
  } catch {
    // No DB row contents, account identity, SQL or private clues in error response/logs.
    return auth.finish(fail('creations_unavailable', 503));
  }
}
