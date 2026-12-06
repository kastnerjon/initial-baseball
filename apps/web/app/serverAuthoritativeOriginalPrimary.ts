import 'server-only';
import { isDeepStrictEqual } from 'node:util';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createEditorialDailyPuzzleId, resolvePublicDailyPuzzleSelection,
  validateIssuedDailyCalendarDate, type ProductionCanonicalDailySelector,
} from '@initial-baseball/daily';
import { POINTS_V4_DAILY_RULESET_VERSION, type DailyPuzzle } from '@initial-baseball/shared';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { createPublicDailyPuzzleSource } from './publicDailyPuzzleSource';
import { restoreOriginalPrimary } from './serverOriginalPrimarySnapshot';
import { decodeOriginalPrimaryReceipt } from './serverOriginalPrimaryStore';
import { decodeDailyPuzzleRow } from './supabaseDailyPuzzleRowCodec';

const unavailable = () => new Error('Unable to read authoritative Daily puzzle.');
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw unavailable();
  return value as Record<string, unknown>;
};

/** Never silently fall back to legacy selection on a configured RPC failure. */
export function createAuthoritativeOriginalPrimarySource(
  client: Pick<SupabaseClient, 'rpc'>,
  selectDeterministicPlayers: ProductionCanonicalDailySelector,
  today: () => string = getPacificDailyDateString,
): (date: string) => Promise<DailyPuzzle> {
  return async date => {
    try {
      validateIssuedDailyCalendarDate(date);
      if (date > today()) throw unavailable();
      const { data, error } = await client.rpc('read_authoritative_original_primary', { p_date: date });
      if (error) throw unavailable();
      const response = object(data);
      const observed = response.observed_at;
      if (typeof observed !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(observed)
        || !Number.isFinite(Date.parse(observed))
        || date > getPacificDailyDateString(new Date(observed)) || date > today()) throw unavailable();

      const raw = response.editorial === null ? null : object(response.editorial);
      const record = raw === null ? null : decodeDailyPuzzleRow(raw);
      if (record && record.puzzleDate !== date) throw unavailable();
      if (raw === null || raw.sealed_snapshot_date === null) {
        if (response.receipt !== null) throw unavailable();
        return await createPublicDailyPuzzleSource({
          repository: { getByDate: async () => record }, selectDeterministicPlayers,
        })(date);
      }

      // Only the tuple marker authorizes the immutable receipt. Never regenerate
      // marked clues, even if the receipt is missing or corrupt.
      if (!record || raw.sealed_snapshot_date !== date
        || record.id !== 'daily-' + date + '-v1' || record.version !== 1
        || record.status === 'draft' || record.status === 'archived') throw unavailable();
      const selection = resolvePublicDailyPuzzleSelection(date, record);
      if (selection.kind !== 'editorial') throw unavailable();
      const receipt = decodeOriginalPrimaryReceipt(response.receipt, date);
      const minimumBumps = record.status === 'scheduled' ? 1 : 2;
      if (record.revision < receipt.editorialRevision + minimumBumps
        || !isDeepStrictEqual(selection.canonicalPlayerIds, receipt.clueSnapshot.pitches.map(p => p.canonicalPlayerId)))
        throw unavailable();
      const restored = restoreOriginalPrimary(receipt, {
        puzzleId: createEditorialDailyPuzzleId(date, selection.canonicalPlayerIds),
        puzzleDate: date, puzzleNumber: record.puzzleNumber, rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION,
      });
      return { ...restored, status: record.status };
    } catch { throw unavailable(); }
  };
}
