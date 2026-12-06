import 'server-only';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  createEditorialDailyPuzzleId, validateIssuedDailyCalendarDate,
  type DailyPuzzleEditorialRecord,
} from '@initial-baseball/daily';
import { POINTS_V4_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { createPublicDailyPuzzleSource } from './publicDailyPuzzleSource';
import { captureOriginalPrimary, type OriginalPrimarySnapshot } from './serverOriginalPrimarySnapshot';
import { readOriginalPrimary } from './serverOriginalPrimaryStore';
import { DAILY_PUZZLE_COLUMNS } from './supabaseDailyPuzzleRepository';
import { decodeDailyPuzzleRow } from './supabaseDailyPuzzleRowCodec';

type Approval = Readonly<{
  puzzleDate: string; puzzleId: string; expectedRevision: number; digest: string;
}>;
type Editorial = Readonly<{ record: DailyPuzzleEditorialRecord; marked: boolean }>;

export class OriginalPrimarySealError extends Error {
  constructor(readonly kind: 'invalid' | 'conflict' | 'unavailable') {
    super('Original primary sealing could not be verified.');
  }
}
const conflict = () => new OriginalPrimarySealError('conflict');
const unavailable = () => new OriginalPrimarySealError('unavailable');

function validateDate(date: string) {
  try { validateIssuedDailyCalendarDate(date); } catch { throw new OriginalPrimarySealError('invalid'); }
}
function validRevision(revision: number) {
  return Number.isSafeInteger(revision) && revision >= 0 && revision < 2147483647;
}

/** Bind the explicit editor approval to the canonical private snapshot, not just its roster hash. */
function approval(snapshot: OriginalPrimarySnapshot, expectedRevision: number): Approval {
  const { puzzleDate, puzzleId, puzzleNumber, rulesetVersion, clueSnapshot } = snapshot;
  const digest = createHash('sha256').update(JSON.stringify([
    'original-primary-seal-v1', puzzleDate, puzzleId, puzzleNumber, rulesetVersion,
    expectedRevision, clueSnapshot,
  ])).digest('hex');
  return { puzzleDate, puzzleId, expectedRevision, digest };
}

async function readEditorial(client: SupabaseClient, date: string): Promise<Editorial> {
  const { data, error } = await client.from('daily_editorial_puzzles')
    .select(DAILY_PUZZLE_COLUMNS + ',sealed_snapshot_date').eq('puzzle_date', date).maybeSingle();
  if (error) throw unavailable();
  if (data === null) throw conflict();
  const row = data as unknown as Record<string, unknown>;
  const record = decodeDailyPuzzleRow(row);
  if (record.id !== 'daily-' + date + '-v1' || record.puzzleDate !== date || record.version !== 1
      || (row.sealed_snapshot_date !== null && row.sealed_snapshot_date !== date)) throw unavailable();
  return { record, marked: row.sealed_snapshot_date === date };
}

async function candidate(editorial: Editorial, today: () => string) {
  const { record, marked } = editorial;
  if (marked || record.status !== 'scheduled' || record.puzzleDate <= today()
      || !validRevision(record.revision)) throw conflict();
  const materialize = createPublicDailyPuzzleSource({
    repository: { getByDate: async () => record },
    selectDeterministicPlayers: () => { throw unavailable(); },
  });
  const puzzle = await materialize(record.puzzleDate);
  if (puzzle.status !== 'scheduled') throw unavailable();
  const snapshot = captureOriginalPrimary(puzzle, POINTS_V4_DAILY_RULESET_VERSION);
  return { snapshot, approval: approval(snapshot, record.revision) };
}

/** Only a marked, validated receipt establishes success, including after release or response loss. */
async function verifiedApproval(client: SupabaseClient, editorial: Editorial) {
  const { record, marked } = editorial;
  if (!marked || record.status === 'draft') throw unavailable();
  const receipt = await readOriginalPrimary(client, record.puzzleDate);
  const ids = record.selections.map(s => s.canonicalPlayerId);
  const minimumBumps = record.status === 'scheduled' ? 1 : record.status === 'published' ? 2 : 3;
  if (!receipt || receipt.puzzleNumber !== record.puzzleNumber
      || receipt.puzzleId !== createEditorialDailyPuzzleId(record.puzzleDate, ids)
      || record.revision < receipt.editorialRevision + minimumBumps
      || !isDeepStrictEqual(ids, receipt.clueSnapshot.pitches.map(p => p.canonicalPlayerId))) throw unavailable();
  return approval(receipt, receipt.editorialRevision);
}

async function verifyMarked(client: SupabaseClient, editorial: Editorial, approved: Approval) {
  if (!isDeepStrictEqual(await verifiedApproval(client, editorial), approved)) throw conflict();
}

export async function previewOriginalPrimarySeal(client: SupabaseClient, date: string,
  today: () => string = getPacificDailyDateString): Promise<Approval> {
  validateDate(date);
  if (date <= today()) throw conflict();
  try {
    const prepared = await candidate(await readEditorial(client, date), today);
    return prepared.approval;
  } catch (error) {
    if (error instanceof OriginalPrimarySealError) throw error;
    throw unavailable();
  }
}

export async function sealApprovedOriginalPrimary(client: SupabaseClient, approved: Approval, actorId: string,
  today: () => string = getPacificDailyDateString): Promise<{ status: 'created' | 'existing'; puzzleId: string }> {
  validateDate(approved.puzzleDate);
  if (!validRevision(approved.expectedRevision) || !/^[a-f0-9]{64}$/.test(approved.digest)
      || approved.puzzleId !== 'daily-' + approved.puzzleDate + '-editorial-' + approved.puzzleId.slice(-8)
      || !/^[a-f0-9]{8}$/.test(approved.puzzleId.slice(-8))
      || !actorId.trim()) throw new OriginalPrimarySealError('invalid');
  try {
    const editorial = await readEditorial(client, approved.puzzleDate);
    if (editorial.marked) {
      await verifyMarked(client, editorial, approved);
      return { status: 'existing', puzzleId: approved.puzzleId };
    }
    if (editorial.record.revision !== approved.expectedRevision) throw conflict();
    const prepared = await candidate(editorial, today);
    if (!isDeepStrictEqual(prepared.approval, approved) || approved.puzzleDate <= today()) throw conflict();

    // The RPC performs the final date/revision/roster CAS and atomically stores the receipt and marker.
    // An ambiguous response is reconciled once through immutable readback, never by blind mutation.
    let outcome: unknown;
    try {
      const { data, error } = await client.rpc('seal_original_primary', {
        p_date: approved.puzzleDate, p_number: prepared.snapshot.puzzleNumber,
        p_id: prepared.snapshot.puzzleId, p_revision: approved.expectedRevision,
        p_clues: prepared.snapshot.clueSnapshot, p_actor: actorId,
      });
      if (!error) outcome = data;
    } catch { /* The transaction may have committed. */ }
    const after = await readEditorial(client, approved.puzzleDate);
    if (!after.marked) {
      if (outcome === 'conflict') throw conflict();
      throw unavailable();
    }
    await verifyMarked(client, after, approved);
    return { status: outcome === 'created' ? 'created' : 'existing', puzzleId: approved.puzzleId };
  } catch (error) {
    if (error instanceof OriginalPrimarySealError) throw error;
    throw unavailable();
  }
}

/** Read-only editor inspection. A marker alone is insufficient evidence of publication. */
export async function inspectPrimaryPublication(client: SupabaseClient, date: string, revision: number) {
  validateDate(date);
  const editorial = await readEditorial(client, date);
  if (editorial.record.revision !== revision) throw conflict();
  if (!editorial.marked) return null;
  return (await verifiedApproval(client, editorial)).puzzleId;
}
