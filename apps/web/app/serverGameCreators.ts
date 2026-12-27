import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {parseCompletionDisplayName} from '@initial-baseball/shared';

export async function publicCreators(db:SupabaseClient,ids:string[]):Promise<Record<string,string>> {
  const signal=AbortSignal.timeout(2500);
  const issued=await db.from('custom_nine_issued_challenges')
    .select('puzzle_id,creator_account_id').in('puzzle_id',ids)
    .eq('schema_version',2).eq('ruleset_version','points-v4').abortSignal(signal);
  if(issued.error)throw new Error('Creator lookup failed');
  const owners=new Map(issued.data.filter(row=>row.creator_account_id && ids.includes(row.puzzle_id))
    .map(row=>[row.puzzle_id,row.creator_account_id]));
  const names:Record<string,string>={};
  if(!owners.size)return names;
  const aliases=await db.from('custom_lineup_v2_creator_aliases')
    .select('puzzle_id,creator_account_id,display_alias').in('puzzle_id',ids).abortSignal(signal);
  if(aliases.error)throw new Error('Creator lookup failed');
  for(const row of aliases.data){
    if(!row.creator_account_id||owners.get(row.puzzle_id)!==row.creator_account_id)continue;
    const parsed=parseCompletionDisplayName(row.display_alias);
    if(parsed.ok && parsed.displayName===row.display_alias)names[row.puzzle_id]=parsed.displayName;
  }
  return names;
}
