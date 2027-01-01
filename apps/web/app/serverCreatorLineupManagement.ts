import 'server-only';
import { createHash } from 'node:crypto';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { retirementReadsEnabled } from './serverCustomLineupRetirement';
import { isCustomLineupV2CompetitiveReadEnabled } from './serverCustomLineupV2CompetitiveRead';

export function creatorDeletionEnabled() {
  return retirementReadsEnabled()
    && process.env.CUSTOM_LINEUP_RETIREMENT_WRITE_ENABLED === 'true'
    && isCustomLineupV2CompetitiveReadEnabled();
}

// A stale-page fence only. The database checks the immutable issuer against
// the verified session on every insertion, even on a duplicate retry.
export function managementContext(accountId: string, puzzleId: string) {
  return createHash('sha256').update('initial-baseball:manage:v1:'+accountId+':'+puzzleId).digest('hex');
}

export async function retireCreatorLineup(accountId: string, puzzleId: string) {
  const { data, error } = await createServerSupabaseClient().from('custom_lineup_retirements')
    .upsert({ puzzle_id:puzzleId, owner_id:accountId }, { onConflict:'puzzle_id', ignoreDuplicates:true })
    .select('puzzle_id').abortSignal(AbortSignal.timeout(8000));
  if (error?.code === 'PT404') return 'missing';
  if (error || !Array.isArray(data) || data.length > 1 || (data.length === 1 && data[0]?.puzzle_id !== puzzleId)) {
    throw new Error('Could not confirm lineup deletion.');
  }
  return 'retired';
}
