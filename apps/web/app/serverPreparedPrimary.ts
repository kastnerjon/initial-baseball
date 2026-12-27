import 'server-only';
import { isDeepStrictEqual } from 'node:util';
import { createEditorialDailyPuzzleId, type DailyPuzzleEditorialRecord } from '@initial-baseball/daily';
import { POINTS_V4_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import { requiredPreparedPrimaryStart } from './forwardPrimaryPolicy';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { createPublicDailyPuzzleSource } from './publicDailyPuzzleSource';
import { captureOriginalPrimary, restoreOriginalPrimary, type OriginalPrimarySnapshot } from './serverOriginalPrimarySnapshot';
import type { DailyRuntimePuzzle } from './dailyRuntimeContracts';

type PreparedSnapshot = OriginalPrimarySnapshot & Readonly<{ schemaVersion: 1; editorialRevision: number }>;
type PreparedFields = { prepared_snapshot?: PreparedSnapshot | null };
const unavailable = () => new Error('Prepared Daily content unavailable.');

/** One server-owned materialization for both the editor CAS and ticketed batch insert.
 * A draft remains a draft, and an approved schedule captures its exact proposed revision.
 * The database supplies preparedAt; never accept that timestamp from a caller.
 */
export async function prepareOriginalPrimaryFields(record: DailyPuzzleEditorialRecord,
  env: Record<string, string | undefined> = process.env,
  today: () => string = getPacificDailyDateString,
  recovery?: 'missing-dec27'): Promise<PreparedFields> {
  const allowed = () => {
    const now = today();
    return recovery === 'missing-dec27'
      ? now === '2026-12-27' && record.puzzleDate === now && record.revision === 1 && record.status === 'scheduled'
      : record.puzzleDate > now;
  };
  const cutoff = requiredPreparedPrimaryStart(env);
  if (cutoff === null || record.puzzleDate < cutoff) return {};
  if (!allowed()) throw unavailable();
  if (record.status === 'draft') return { prepared_snapshot: null };
  if (record.status !== 'scheduled' || record.version !== 1 ||
      record.id !== 'daily-' + record.puzzleDate + '-v1') throw unavailable();
  try {
    const materialize = createPublicDailyPuzzleSource({
      repository: { getByDate: async () => record },
      selectDeterministicPlayers: () => { throw unavailable(); },
    });
    const snapshot = captureOriginalPrimary(await materialize(record.puzzleDate), POINTS_V4_DAILY_RULESET_VERSION);
    if (!allowed()) throw unavailable();
    return { prepared_snapshot: { ...snapshot, schemaVersion: 1, editorialRevision: record.revision } };
  } catch { throw unavailable(); }
}

/** Caller must first authorize the coherent released tuple and matching cutoff.
 * Validate exact editorial provenance and restore only frozen clues, not today's dataset.
 */
export function restorePreparedPrimary(record: DailyPuzzleEditorialRecord, value: unknown,
  observed: string): DailyRuntimePuzzle {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw unavailable();
    const row = value as Record<string, unknown>;
    const date = record.puzzleDate;
    if (record.status !== 'scheduled' || record.version !== 1 || record.id !== 'daily-' + date + '-v1'
      || row.schemaVersion !== 1 || row.editorialRevision !== record.revision
      || row.puzzleDate !== date || row.puzzleNumber !== record.puzzleNumber
      || row.rulesetVersion !== POINTS_V4_DAILY_RULESET_VERSION
      || typeof row.preparedAt !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(row.preparedAt)
      || !Number.isFinite(Date.parse(row.preparedAt)) || Date.parse(row.preparedAt) > Date.parse(observed)
      || (getPacificDailyDateString(new Date(row.preparedAt)) >= date
          && !(date === '2026-12-27' && record.revision === 1
            && getPacificDailyDateString(new Date(row.preparedAt)) === date))
      || Object.keys(row).length !== 8) throw unavailable();
    const ids = [...record.selections].sort((a,b) => a.slot-b.slot).map(s => s.canonicalPlayerId);
    const expected = { puzzleId: createEditorialDailyPuzzleId(date, ids), puzzleDate: date,
      puzzleNumber: record.puzzleNumber, rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION };
    const snapshot = { puzzleId: row.puzzleId, puzzleDate: row.puzzleDate, puzzleNumber: row.puzzleNumber,
      rulesetVersion: row.rulesetVersion, clueSnapshot: row.clueSnapshot } as OriginalPrimarySnapshot;
    if (!isDeepStrictEqual(ids, snapshot.clueSnapshot.pitches.map(p => p.canonicalPlayerId))) throw unavailable();
    const restored = restoreOriginalPrimary(snapshot, expected);
    return { ...restored, status: record.status, originalPrimarySealed: true };
  } catch { throw unavailable(); }
}
