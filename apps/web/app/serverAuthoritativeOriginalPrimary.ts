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
import { captureOriginalPrimary, restoreOriginalPrimary } from './serverOriginalPrimarySnapshot';
import { requiredPrimaryStart, requiredPreparedPrimaryStart } from './forwardPrimaryPolicy';
import { restorePreparedPrimary } from './serverPreparedPrimary';
import { decodeOriginalPrimaryReceipt } from './serverOriginalPrimaryStore';
import { decodeDailyPuzzleRow } from './supabaseDailyPuzzleRowCodec';

import { MissingPreparedDaily } from './missingPreparedDaily';
const unavailable = () => new Error('Unable to read authoritative Daily puzzle.');
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw unavailable();
  return value as Record<string, unknown>;
};
type Client = Pick<SupabaseClient, 'rpc'>;

async function readCoherent(client: Client, date: string, today: () => string, signal?: AbortSignal) {
  validateIssuedDailyCalendarDate(date);
  if (date > today()) throw unavailable();
  const request = client.rpc('read_authoritative_original_primary', { p_date: date });
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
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
  const cutoff = response.required_from ?? null;
  if (cutoff !== null && typeof cutoff !== 'string') throw unavailable();
  if (cutoff !== null) validateIssuedDailyCalendarDate(cutoff);
  const preparedFrom = response.prepared_from ?? null;
  if (preparedFrom !== null && typeof preparedFrom !== 'string') throw unavailable();
  if (preparedFrom !== null) {
    validateIssuedDailyCalendarDate(preparedFrom);
    if (preparedFrom !== cutoff) throw unavailable();
  }
  const preparedPolicyInactive = response.required_from === null && response.prepared_from === null;
  return { raw, record, receipt: response.receipt, marked, observedDate, observed, cutoff, preparedFrom, preparedPolicyInactive };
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
  if (Date.parse(receipt.issuedAt) > Date.parse(state.observed)) throw unavailable();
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

function requireMatchingPolicy(state: Awaited<ReturnType<typeof readCoherent>>, requiredFrom: string | null,
  preparedFrom: string | null) {
  if (state.cutoff !== requiredFrom || state.preparedFrom !== preparedFrom) throw unavailable();
  if (preparedFrom !== null && preparedFrom !== requiredFrom) throw unavailable();
}

function requireReadablePolicy(state: Awaited<ReturnType<typeof readCoherent>>, requiredFrom: string | null,
  preparedFrom: string | null, today: string) {
  // A prepared deployment can take traffic ahead of the database switch.
  // Both clocks must still be before the cutoff and the migrated reader must
  // explicitly report an inactive policy. Writes still require an exact match.
  if (preparedFrom !== null && preparedFrom === requiredFrom && state.preparedPolicyInactive
    && today < preparedFrom && state.observedDate < preparedFrom) return;
  requireMatchingPolicy(state, requiredFrom, preparedFrom);
}

function preparedPuzzle(date: string, state: Awaited<ReturnType<typeof readCoherent>>): DailyRuntimePuzzle | null {
  if (state.preparedFrom === null || date < state.preparedFrom) {
    if (state.raw?.prepared_snapshot != null) throw unavailable();
    return null;
  }
  if (state.marked || state.receipt !== null || !state.record) throw unavailable();
  return restorePreparedPrimary(state.record, state.raw?.prepared_snapshot, state.observed);
}

function missingPrepared(date: string, state: Awaited<ReturnType<typeof readCoherent>>, today: () => string) {
  return state.preparedFrom !== null && date >= state.preparedFrom && date === state.observedDate
    && date === today() && state.receipt === null && !state.marked
    && (state.raw === null || (state.record?.status === 'draft' && state.raw.prepared_snapshot === null));
}

/** One server-only release path for rollover and first-play recovery. No historical synthesis. */
export async function ensureReleasedOriginalPrimary(client: Client, date: string, requiredFrom: string,
  today: () => string = getPacificDailyDateString,
  state?: Awaited<ReturnType<typeof readCoherent>>): Promise<DailyRuntimePuzzle> {
  const before = state ?? await readCoherent(client, date, today);
  requireMatchingPolicy(before, requiredFrom, null);
  if (before.raw?.prepared_snapshot != null) throw unavailable();
  if (date < requiredFrom) throw unavailable();
  if (before.marked) return restoreMarked(date, before);
  const record = before.record;
  if (date !== today() || date !== before.observedDate || !record || record.status !== 'scheduled'
    || record.id !== 'daily-' + date + '-v1' || record.version !== 1) throw unavailable();
  const materialize = createPublicDailyPuzzleSource({
    repository: { getByDate: async () => record },
    selectDeterministicPlayers: () => { throw unavailable(); },
  });
  const candidate = captureOriginalPrimary(await materialize(date), POINTS_V4_DAILY_RULESET_VERSION);
  if (date !== today()) throw unavailable();
  // A response may be lost after commit, or a competing request may win.
  // Only the coherent marked receipt establishes success, never the candidate.
  try {
    await client.rpc('release_original_primary', {
      p_date: date, p_number: candidate.puzzleNumber, p_id: candidate.puzzleId,
      p_revision: record.revision, p_clues: candidate.clueSnapshot, p_required_from: requiredFrom,
    });
  } catch { /* reconcile exactly once below */ }
  const after = await readCoherent(client, date, today);
  requireMatchingPolicy(after, requiredFrom, null);
  if (!after.marked) throw unavailable();
  const verified = restoreMarked(date, after);
  if (verified.id !== candidate.puzzleId) throw unavailable();
  return verified;
}

/** Never silently fall back to legacy selection on a configured RPC failure. */
export function createAuthoritativeOriginalPrimarySource(
  client: Client,
  selectDeterministicPlayers: ProductionCanonicalDailySelector,
  today: () => string = getPacificDailyDateString,
  requiredFrom: string | null = null,
  preparedFrom: string | null = requiredPreparedPrimaryStart(),
): (date: string) => Promise<DailyRuntimePuzzle> {
  return async date => {
    try {
      const state = await readCoherent(client, date, today);
      requireReadablePolicy(state, requiredFrom, preparedFrom, today());
      if (missingPrepared(date, state, today)) throw new MissingPreparedDaily(date);
      const prepared = preparedPuzzle(date, state);
      if (prepared) return prepared;
      if (state.marked) return restoreMarked(date, state);
      if (requiredFrom !== null && date >= requiredFrom)
        return await ensureReleasedOriginalPrimary(client, date, requiredFrom, today, state);
      return await createPublicDailyPuzzleSource({
        repository: { getByDate: async () => state.record }, selectDeterministicPlayers,
      })(date);
    } catch (error) {
      if (error instanceof MissingPreparedDaily) throw error;
      throw unavailable();
    }
  };
}

/** Released exact-ID admission, including today. The Archive catalog remains past-only. */
export async function readMarkedOriginalPrimary(
  client: Client, date: string, puzzleId: string,
  today: () => string = getPacificDailyDateString,
  requiredFrom: string | null = requiredPrimaryStart(),
  preparedFrom: string | null = requiredPreparedPrimaryStart(),
  signal?: AbortSignal,
): Promise<DailyPuzzle | null> {
  try {
    validateIssuedDailyCalendarDate(date);
    if (date > today() || signal?.aborted || !isOriginalPrimaryPuzzleId(date, puzzleId)) return null;
    const state = await readCoherent(client, date, today, signal);
    if (signal?.aborted) return null;
    requireReadablePolicy(state, requiredFrom, preparedFrom, today());
    if (date > state.observedDate || date > today()) return null;
    const prepared = preparedPuzzle(date, state);
    if (prepared) return prepared.id === puzzleId ? prepared : null;
    if (!state.marked) return null;
    // Archived editorial rows retain the existing unavailable policy.
    if (state.record?.status === 'archived') return null;
    const puzzle = restoreMarked(date, state);
    return puzzle.id === puzzleId ? puzzle : null;
  } catch { throw unavailable(); }
}

/** Optional Discover metadata only. Unlike the gameplay source, never release,
 * synthesize, or regenerate a primary. Return only the verified frozen identity. */
export async function readCurrentFrozenPrimaryIdentity(
  client: Client, date: string, signal?: AbortSignal,
  today: () => string = getPacificDailyDateString,
  requiredFrom: string | null = requiredPrimaryStart(),
  preparedFrom: string | null = requiredPreparedPrimaryStart(),
): Promise<{ puzzleId: string; puzzleDate: string; puzzleNumber: number } | null> {
  if (date !== today() || signal?.aborted) return null;
  const state = await readCoherent(client, date, today, signal);
  requireReadablePolicy(state, requiredFrom, preparedFrom, today());
  if (date !== today() || signal?.aborted) return null;
  if (state.observedDate !== date) throw unavailable();
  if (missingPrepared(date, state, today)) return null;
  const prepared = preparedPuzzle(date, state);
  const puzzle = prepared ?? (state.marked && state.record?.status !== 'archived' ? restoreMarked(date, state) : null);
  return puzzle ? { puzzleId: puzzle.id, puzzleDate: puzzle.puzzleDate, puzzleNumber: puzzle.puzzleNumber } : null;
}
