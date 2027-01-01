import 'server-only';
import { createServerSupabaseClient } from './serverSupabaseClient';

export function retirementReadsEnabled(): boolean {
  return process.env.CUSTOM_LINEUP_RETIREMENT_READ_ENABLED === 'true';
}

// Raised by reservation writers or the preview check on explicit
// rejection. An outage, auth failure or missing game cannot prove retirement.
export class RetiredCustomLineup extends Error {
  constructor() { super('Lineup closed to new players.'); }
}

// Creator previews never reserve. Check only that path, after owner/marker
// verification. Existing attempts and scorecards bypass this read entirely.
export async function checkCreatorPreview(puzzleId: string): Promise<void> {
  if (!retirementReadsEnabled()) return;
  const { data, error } = await createServerSupabaseClient().from('custom_lineup_retirements')
    .select('puzzle_id').eq('puzzle_id', puzzleId).maybeSingle();
  if (error || (data !== null && data?.puzzle_id !== puzzleId)) {
    throw new Error('Could not verify creator preview.');
  }
  if (data !== null) throw new RetiredCustomLineup();
}
