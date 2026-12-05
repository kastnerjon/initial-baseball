import 'server-only';
import { isDeepStrictEqual } from 'node:util';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DailyPuzzle } from '@initial-baseball/shared';
import { captureOriginalPrimary } from './serverOriginalPrimarySnapshot';

/** Private staging only. Supply an authorized future schedule and its reviewed revision. */
export async function storeOriginalPrimary(client: SupabaseClient, puzzle: DailyPuzzle,
  rulesetVersion: string, editorialRevision: number) {
  try {
    if (puzzle.status !== 'scheduled' || !Number.isSafeInteger(editorialRevision) || editorialRevision < 0) {
      throw new Error();
    }
    const snapshot = captureOriginalPrimary(puzzle, rulesetVersion);
    const row = {
      puzzle_id: snapshot.puzzleId, puzzle_date: snapshot.puzzleDate,
      puzzle_number: snapshot.puzzleNumber, ruleset_version: snapshot.rulesetVersion,
      editorial_revision: editorialRevision, clue_snapshot: snapshot.clueSnapshot,
    };
    const table = client.from('original_primary_snapshots');
    const columns = Object.keys(row).join(',');
    const inserted = await table.insert(row).select(columns).single();
    if (!inserted.error && isDeepStrictEqual(inserted.data, row)) return 'created' as const;
    if (inserted.error?.code !== '23505') throw new Error();
    const existing = await table.select(columns).eq('puzzle_date', puzzle.puzzleDate).single();
    if (existing.error) throw new Error();
    return isDeepStrictEqual(existing.data, row) ? 'existing' as const : 'conflict' as const;
  } catch { throw new Error('Unable to verify original Daily issuance.'); }
}
