import 'server-only';
import { isDeepStrictEqual } from 'node:util';
import { validateIssuedDailyCalendarDate } from '@initial-baseball/daily';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DailyPuzzle } from '@initial-baseball/shared';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { requiredPrimaryStart } from './forwardPrimaryPolicy';
import {
  captureOriginalPrimary, verifyOriginalPrimarySnapshot, type OriginalPrimarySnapshot,
} from './serverOriginalPrimarySnapshot';

const table = 'original_primary_snapshots';
const columns = 'puzzle_id,puzzle_date,puzzle_number,ruleset_version,editorial_revision,clue_snapshot,issued_at';
// Before rollout the old schema has no issuance_mode column. Active release
// requires the migrated schema; never infer the mode from a timestamp.
const receiptColumns = () => requiredPrimaryStart() === null ? columns : columns + ',issuance_mode';
const unavailable = () => new Error('Unable to verify original Daily issuance.');
type StoredOriginalPrimary = OriginalPrimarySnapshot & Readonly<{ editorialRevision: number; issuedAt: string }>;
const validRevision = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;

// Absent mode is the legacy pre-migration advance receipt. Only the new
// restricted release RPC may write the release mode; same-day is never inferred.
export function validIssuanceDate(mode: unknown, issued: string, date: string): boolean {
  if (mode === 'release') return issued === date;
  return (mode === undefined || mode === 'advance') && issued < date;
}

export function decodeOriginalPrimaryReceipt(value: unknown, date: string): StoredOriginalPrimary {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw unavailable();
  const row = value as Record<string, unknown>;
  if (typeof row.puzzle_id !== 'string' || row.puzzle_date !== date ||
      typeof row.puzzle_number !== 'number' || !Number.isSafeInteger(row.puzzle_number) ||
      typeof row.ruleset_version !== 'string' || !validRevision(row.editorial_revision) ||
      typeof row.issued_at !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(row.issued_at) ||
      !Number.isFinite(Date.parse(row.issued_at)) ||
      !validIssuanceDate(row.issuance_mode, getPacificDailyDateString(new Date(row.issued_at)), date)) throw unavailable();
  const cohort = { puzzleId: row.puzzle_id, puzzleDate: date,
    puzzleNumber: row.puzzle_number, rulesetVersion: row.ruleset_version };
  return {
    ...verifyOriginalPrimarySnapshot({
      ...cohort, clueSnapshot: row.clue_snapshot as OriginalPrimarySnapshot['clueSnapshot'],
    }, cohort),
    editorialRevision: row.editorial_revision, issuedAt: row.issued_at,
  };
}

/** Private staging readback only; not evidence of authorization to serve a live or archived puzzle. */
export async function readOriginalPrimary(client: SupabaseClient, date: string): Promise<StoredOriginalPrimary | null> {
  try {
    validateIssuedDailyCalendarDate(date);
    const { data, error } = await client.from(table).select(receiptColumns()).eq('puzzle_date', date).maybeSingle();
    if (error) throw unavailable();
    return data === null ? null : decodeOriginalPrimaryReceipt(data, date);
  } catch { throw unavailable(); }
}

/** Supply the originally authorized scheduled puzzle and its reviewed revision, not a regenerated candidate. */
export async function storeOriginalPrimary(client: SupabaseClient, puzzle: DailyPuzzle,
  rulesetVersion: string, editorialRevision: number) {
  try {
    if (puzzle.status !== 'scheduled' || !validRevision(editorialRevision)) throw unavailable();
    const snapshot = captureOriginalPrimary(puzzle, rulesetVersion);
    const matches = (stored: StoredOriginalPrimary) => isDeepStrictEqual({
      puzzleId: stored.puzzleId, puzzleDate: stored.puzzleDate, puzzleNumber: stored.puzzleNumber,
      rulesetVersion: stored.rulesetVersion, clueSnapshot: stored.clueSnapshot,
    }, snapshot) && stored.editorialRevision === editorialRevision;

    // The BEFORE INSERT guard checks current date and revision before uniqueness.
    // Read the immutable receipt first, so retries do not depend on mutable editorial state.
    const existing = await readOriginalPrimary(client, snapshot.puzzleDate);
    if (existing) return matches(existing) ? 'existing' as const : 'conflict' as const;

    const row = {
      puzzle_id: snapshot.puzzleId, puzzle_date: snapshot.puzzleDate,
      puzzle_number: snapshot.puzzleNumber, ruleset_version: snapshot.rulesetVersion,
      editorial_revision: editorialRevision, clue_snapshot: snapshot.clueSnapshot,
    };
    try {
      const inserted = await client.from(table).insert(row).select(receiptColumns()).single();
      if (!inserted.error && matches(decodeOriginalPrimaryReceipt(inserted.data, snapshot.puzzleDate))) return 'created' as const;
    } catch { /* An ambiguous response may have committed. Reconcile once, never blindly retry insertion. */ }
    const recovered = await readOriginalPrimary(client, snapshot.puzzleDate);
    if (!recovered) throw unavailable();
    return matches(recovered) ? 'existing' as const : 'conflict' as const;
  } catch { throw unavailable(); }
}
