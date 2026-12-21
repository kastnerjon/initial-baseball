import 'server-only';
import { validateCustomLineupPuzzleId } from '@initial-baseball/daily';
import { parseCompletionDisplayName,parseCustomLineupTitle } from '@initial-baseball/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServerSupabaseClient } from './serverSupabaseClient';

type Metadata=Readonly<{title:string|null;creatorAlias:string|null}>;
export function isCustomLineupCreatorAttributionEnabled(env:Record<string,string|undefined>=process.env):boolean {
  return env.CREATOR_AUTH_ENABLED==='true' && env.CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED==='true'
    && env.CUSTOM_LINEUP_CREATOR_ATTRIBUTION_ENABLED==='true';
}
export function decodeCustomCreatorAlias(value:unknown):{alias:string|null}|null{
  if(value===null||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==1||!Object.hasOwn(value,'alias'))return null;
  const alias=(value as Record<string,unknown>).alias;
  if(alias===null)return {alias:null};
  const parsed=parseCompletionDisplayName(alias);
  return parsed.ok?{alias:parsed.displayName}:null;
}
export function decodeCustomLineupMetadata(value:unknown):Metadata|null{
  if(value===null)return null;
  if(typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==2
    ||!Object.hasOwn(value,'title')||!Object.hasOwn(value,'creatorAlias'))throw new Error('Custom metadata unavailable.');
  const raw=value as Record<string,unknown>;
  const title=parseCustomLineupTitle(raw.title);
  const name=parseCompletionDisplayName(raw.creatorAlias);
  if(raw.creatorAlias!==null&&(!name.ok||name.displayName!==raw.creatorAlias))throw new Error('Custom metadata unavailable.');
  return {title:title.ok?title.title:null,creatorAlias:name.ok?name.displayName:null};
}
export async function readCustomLineupMetadata(client:SupabaseClient,puzzleId:string,
  verifiedOwnerId:string|null=null,signal?:AbortSignal):Promise<Metadata|null>{
  validateCustomLineupPuzzleId(puzzleId);
  let query=client.rpc('read_custom_lineup_v2_metadata_v1',{
    p_challenge_id:puzzleId,p_creator_account_id:verifiedOwnerId,
  });
  if(signal!==undefined)query=query.abortSignal(signal);
  const result=await query;
  if(result.error!==null)throw new Error('Custom metadata unavailable.');
  return decodeCustomLineupMetadata(result.data);
}
/** Only a safe metadata projection; a timeout or missing table never blocks play. */
export async function readCustomLineupDisplayMetadata(puzzleId:string):Promise<Metadata|null>{
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    const deadline=new Promise<null>(resolve=>{
      timer=setTimeout(()=>{controller.abort();resolve(null);},1200);
    });
    return await Promise.race([readCustomLineupMetadata(createServerSupabaseClient(),puzzleId,null,controller.signal),deadline]);
  }catch{return null;}
  finally{if(timer!==undefined)clearTimeout(timer);}
}
export async function setCustomLineupCreatorAlias(client:SupabaseClient,puzzleId:string,
  verifiedOwnerId:string,alias:string|null):Promise<boolean>{
  validateCustomLineupPuzzleId(puzzleId);
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(verifiedOwnerId))return false;
  if(alias!==null){
    const name=parseCompletionDisplayName(alias);
    if(!name.ok||name.displayName!==alias)return false;
  }
  const result=await client.rpc('set_custom_lineup_v2_creator_alias_v1',{
    p_challenge_id:puzzleId,p_creator_account_id:verifiedOwnerId,p_display_alias:alias,
  });
  if(result.error!==null||typeof result.data!=='boolean')throw new Error('Custom attribution unavailable.');
  return result.data;
}
