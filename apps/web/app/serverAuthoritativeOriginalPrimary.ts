import 'server-only';
import { isDeepStrictEqual } from 'node:util';
import type { DailyRuntimePuzzle } from './dailyRuntimeContracts';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createEditorialDailyPuzzleId, resolvePublicDailyPuzzleSelection,
  validateIssuedDailyCalendarDate, type ProductionCanonicalDailySelector,
} from '@initial-baseball/daily';
import { POINTS_V4_DAILY_RULESET_VERSION, type DailyPuzzle } from '@initial-baseball/shared';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { isOriginalPrimaryPuzzleId } from './originalPrimaryReplayIdentity';
import { createPublicDailyPuzzleSource } from './publicDailyPuzzleSource';
import { restoreOriginalPrimary } from './serverOriginalPrimarySnapshot';
import { decodeOriginalPrimaryReceipt } from './serverOriginalPrimaryStore';
import { decodeDailyPuzzleRow } from './supabaseDailyPuzzleRowCodec';

const unavailable = () => new Error('Unable to read authoritative Daily puzzle.');
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw unavailable();
  return value as Record<string, unknown>;
};
type Client = Pick<SupabaseClient, 'rpc'>;

async function readCoherent(client: Client, date: string, today: () => string) {
  validateIssuedDailyCalendarDate(date);
  if (date > today()) throw unavailable();
  const { data, error } = await client.rpc('read_authoritative_original_primary', { p_date: date });
  if (error) throw unavailable();
  const response = object(data);
  const observed = response.observed_at;
  if (typeof observed !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(observed)
    || !Number.isFinite(Date.parse(observed))) throw unavailable();
  const observedDate = getPacificDailyDateString(new Date(observed));
  if (date > observedDate || date > today()) throw unavailable();
  const raw = response.editorial === null ? null : object(response.editorial);
  const record = raw === null ? null : decodeDailyPuzzleRow(raw);
  if (record && record.puzzleDate !== date) throw unavailable();
  const marked = raw !== null && raw.sealed_snapshot_date !== null;
  if (!marked && response.receipt !== null) throw unavailable();
  return { raw, record, receipt: response.receipt, marked, observedDate };
}

function restoreMarked(date: string, state: Awaited<ReturnType<typeof readCoherent>>): DailyRuntimePuzzle {
  const { raw, record } = state;
  // Only the tuple marker authorizes the immutable receipt. Never regenerate
  // marked clues, even if the receipt is missing or corrupt.
  if (!record || raw?.sealed_snapshot_date !== date
    || record.id !== 'daily-' + date + '-v1' || record.version !== 1
    || record.status === 'draft' || record.status === 'archived') throw unavailable();
  const selection = resolvePublicDailyPuzzleSelection(date, record);
  if (selection.kind !== 'editorial') throw unavailable();
  const receipt = decodeOriginalPrimaryReceipt(state.receipt, date);
  const minimumBumps = record.status === 'scheduled' ? 1 : 2;
  if (record.revision < receipt.editorialRevision + minimumBumps
    || !isDeepStrictEqual(selection.canonicalPlayerIds, receipt.clueSnapshot.pitches.map(p => p.canonicalPlayerId)))
    throw unavailable();
  const restored = restoreOriginalPrimary(receipt, {
    puzzleId: createEditorialDailyPuzzleId(date, selection.canonicalPlayerIds),
    puzzleDate: date, puzzleNumber: record.puzzleNumber, rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION,
  });
  return { ...restored, status: record.status, originalPrimarySealed: true };
}

/** Never silently fall back to legacy selection on a configured RPC failure. */
export function createAuthoritativeOriginalPrimarySource(
  client: Client,
  selectDeterministicPlayers: ProductionCanonicalDailySelector,
  today: () => string = getPacificDailyDateString,
  requiredFrom: string | null = null,
): (date: string) => Promise<DailyRuntimePuzzle> {
  return async date => {
    try {
      const state = await readCoherent(client, date, today);
      if (state.marked) return restoreMarked(date, state);
      if (requiredFrom !== null && date >= requiredFrom) throw unavailable();
      return await createPublicDailyPuzzleSource({
        repository: { getByDate: async () => state.record }, selectDeterministicPlayers,
      })(date);
    } catch { throw unavailable(); }
  };
}

/** Released exact-ID admission, including today. The Archive catalog remains past-only. */
export async function readMarkedOriginalPrimary(
  client: Client, date: string, puzzleId: string,
  today: () => string = getPacificDailyDateString,
): Promise<DailyPuzzle | null> {
  try {
    validateIssuedDailyCalendarDate(date);
    if (date > today() || !isOriginalPrimaryPuzzleId(date, puzzleId)) return null;
    const state = await readCoherent(client, date, today);
    if (date > state.observedDate || date > today() || !state.marked) return null;
    // Archived editorial rows retain the existing unavailable policy.
    if (state.record?.status === 'archived') return null;
    const puzzle = restoreMarked(date, state);
    return puzzle.id === puzzleId ? puzzle : null;
  } catch { throw unavailable(); }
}
