import 'server-only';
import type {
  DailyPuzzleEditorialRecord,
  DailyPuzzleRepository,
} from '@initial-baseball/daily';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  SupabaseDailyPuzzleRepositoryError,
  decodeDailyPuzzleRow,
  encodeDailyPuzzleInsert,
  encodeDailyPuzzleUpdate,
  validateDailyPuzzleRevisionTransition,
} from './supabaseDailyPuzzleRowCodec';

import { prepareOriginalPrimaryFields } from './serverPreparedPrimary';

const DAILY_PUZZLES_TABLE = 'daily_editorial_puzzles';
export const DAILY_PUZZLE_COLUMNS = [
  'id',
  'puzzle_date',
  'puzzle_number',
  'version',
  'revision',
  'status',
  'lineup_contract_version',
  'selections',
  'created_at',
  'created_by',
  'updated_at',
  'updated_by',
  'scheduled_at',
  'scheduled_by',
  'published_at',
  'published_by',
  'archived_at',
  'archived_by',
].join(',');

export {
  SupabaseDailyPuzzleRepositoryError,
  type SupabaseDailyPuzzleRepositoryErrorKind,
} from './supabaseDailyPuzzleRowCodec';

export function createSupabaseDailyPuzzleRepository(
  client: SupabaseClient,
  prepare = prepareOriginalPrimaryFields,
): DailyPuzzleRepository {
  return {
    async getByDate(puzzleDate) {
      const { data, error } = await client
        .from(DAILY_PUZZLES_TABLE)
        .select(DAILY_PUZZLE_COLUMNS)
        .eq('puzzle_date', puzzleDate)
        .maybeSingle();

      if (error !== null) throwQueryError('read Daily puzzle', error);
      return data === null ? null : decodeDailyPuzzleRow(data);
    },

    async listByDateRange(startDate, endDate) {
      const { data, error } = await client
        .from(DAILY_PUZZLES_TABLE)
        .select(DAILY_PUZZLE_COLUMNS)
        .gte('puzzle_date', startDate)
        .lte('puzzle_date', endDate)
        .order('puzzle_date', { ascending: true });

      if (error !== null) throwQueryError('list Daily puzzles', error);
      return (data ?? [])
        .map(decodeDailyPuzzleRow)
        .sort((left, right) => left.puzzleDate.localeCompare(right.puzzleDate));
    },

    async save(record, options) {
      validateDailyPuzzleRevisionTransition(record, options);
      const fields = await prepare(record);
      return options.expectedRevision === null
        ? insertDailyPuzzle(client, record, fields)
        : updateDailyPuzzle(client, record, options.expectedRevision, fields);
    },
  };
}

async function insertDailyPuzzle(
  client: SupabaseClient,
  record: DailyPuzzleEditorialRecord,
  fields: Awaited<ReturnType<typeof prepareOriginalPrimaryFields>>,
): Promise<DailyPuzzleEditorialRecord> {
  const { data, error } = await client
    .from(DAILY_PUZZLES_TABLE)
    .insert({ ...encodeDailyPuzzleInsert(record), ...fields })
    .select(DAILY_PUZZLE_COLUMNS)
    .single();

  if (error !== null) {
    if ((error.code === '23505' || error.code === '40001')) throwConflict(record.puzzleDate, null);
    throwQueryError('create Daily puzzle', error);
  }
  return decodeDailyPuzzleRow(data);
}

async function updateDailyPuzzle(
  client: SupabaseClient,
  record: DailyPuzzleEditorialRecord,
  expectedRevision: number,
  fields: Awaited<ReturnType<typeof prepareOriginalPrimaryFields>>,
): Promise<DailyPuzzleEditorialRecord> {
  const { data, error } = await client
    .from(DAILY_PUZZLES_TABLE)
    .update({ ...encodeDailyPuzzleUpdate(record), ...fields })
    .eq('puzzle_date', record.puzzleDate)
    .eq('lineup_contract_version', 1)
    .eq('revision', expectedRevision)
    .select(DAILY_PUZZLE_COLUMNS)
    .maybeSingle();

  if (error !== null) {
    if (error.code === '40001') throwConflict(record.puzzleDate, expectedRevision);
    throwQueryError('update Daily puzzle', error);
  }
  if (data === null) throwConflict(record.puzzleDate, expectedRevision);
  return decodeDailyPuzzleRow(data);
}

function throwConflict(puzzleDate: string, expectedRevision: number | null): never {
  throw new SupabaseDailyPuzzleRepositoryError(
    'conflict',
    expectedRevision === null
      ? `Daily puzzle already exists for ${puzzleDate}.`
      : `Daily puzzle ${puzzleDate} no longer has expected revision ${expectedRevision}.`,
  );
}

function throwQueryError(operation: string, error: { message: string }): never {
  throw new SupabaseDailyPuzzleRepositoryError('query', `Could not ${operation}: ${error.message}`);
}
