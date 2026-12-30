import 'server-only';
import type {
  DailyNineAtBatComparisonSource,
  DailyNineAtBatComparisonQuery,
  DailyNineComparisonKey,
  DailyNineComparisonRepository,
  DailyNineCompletedComparisonSource,
  DailyNineScoreBucket,
} from '@initial-baseball/daily';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  measureDailyNineComparisonStage,
  measureDailyNineComparisonSyncStage,
  type DailyNineComparisonStageTimings,
} from './dailyNineComparisonTiming';

const AT_BAT_COMPARISON_FUNCTION = 'daily_nine_at_bat_score_buckets_v2';
const COMPLETED_COMPARISON_FUNCTION = 'daily_nine_completed_score_buckets_v2';

export type SupabaseDailyNineComparisonRepositoryErrorKind = 'invalid-row' | 'query';

export class SupabaseDailyNineComparisonRepositoryError extends Error {
  constructor(
    public readonly kind: SupabaseDailyNineComparisonRepositoryErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'SupabaseDailyNineComparisonRepositoryError';
  }
}

type SupabaseDailyNineComparisonRepositoryOptions = {
  timings?: DailyNineComparisonStageTimings;
  now?: () => number;
  /** Optional caller deadline for completed aggregate reads. */
  signal?: AbortSignal;
};

export function createSupabaseDailyNineComparisonRepository(
  client: SupabaseClient,
  options: SupabaseDailyNineComparisonRepositoryOptions = {},
): DailyNineComparisonRepository {
  const now = options.now ?? Date.now;

  async function measureRpc<T>(operation: () => Promise<T>): Promise<T> {
    if (options.timings === undefined) return operation();
    return measureDailyNineComparisonStage(
      options.timings,
      'provider-rpc',
      operation,
      now,
    );
  }

  function measureDecode<T>(operation: () => T): T {
    if (options.timings === undefined) return operation();
    return measureDailyNineComparisonSyncStage(
      options.timings,
      'provider-decode',
      operation,
      now,
    );
  }

  return {
    async readAtBat(query) {
      const { data, error } = await measureRpc(
        async () => client.rpc(
          AT_BAT_COMPARISON_FUNCTION,
          atBatParams(query),
        ),
      );
      if (error !== null) throwQueryError('read Daily Nine at-bat comparison', error);
      return measureDecode(() => decodeAtBatSource(data));
    },

    async readCompletedGames(key) {
      const { data, error } = await measureRpc(
        async () => {
          const request = client.rpc(COMPLETED_COMPARISON_FUNCTION, completedParams(key));
          return options.signal ? request.abortSignal(options.signal) : request;
        },
      );
      if (error !== null) throwQueryError('read Daily Nine completed comparison', error);
      return measureDecode(() => decodeCompletedSource(data));
    },
  };
}

/** Display-only points-v4 cohorts. Admission and personal comparisons stay with their callers. */
export async function readDiscoverCompletedSources(
  client: SupabaseClient,
  identities: readonly Pick<DailyNineComparisonKey, 'puzzleId' | 'puzzleDate' | 'puzzleNumber'>[],
  signal: AbortSignal,
): Promise<DailyNineCompletedComparisonSource[]> {
  if (!identities.length) return [];
  if (identities.length > 31 || new Set(identities.map(i => i.puzzleId)).size !== identities.length) {
    invalid('Expected up to 31 distinct Discover identities.');
  }
  const keys = identities.map(i => ({ id: i.puzzleId, day: i.puzzleDate, number: i.puzzleNumber }));
  const { data, error } = await client.rpc('discover_official_buckets_v1', { p_keys: keys }).abortSignal(signal);
  if (error !== null) throwQueryError('read Discover comparisons', error);
  const rows = rowArray(data, 'Discover comparisons');
  if (rows.length !== keys.length) invalid('Missing or extra Discover comparison.');
  return keys.map(({ id, day, number }, index) => {
    const row = record(rows[index], 'Discover comparison');
    if (row.id !== id || row.day !== day || row.number !== number) invalid('Mismatched Discover identity.');
    const source = decodeCompletedSource(row.buckets);
    if (source.scoreBuckets.some((b, i, all) => i > 0 && b.points <= all[i - 1]!.points)) {
      invalid('Unordered Discover buckets.');
    }
    return source;
  });
}

/** One immutable cohort per call. Missing slots are genuinely empty. */
export async function readScorecardSources(client: SupabaseClient, key: DailyNineComparisonKey, signal?: AbortSignal) {
  const request = client.rpc('daily_nine_scorecard_buckets_v1', completedParams(key));
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error !== null) throwQueryError('read Daily Nine scorecard', error);
  const slots = Array.from({ length: 9 }, (): unknown[] => []);
  for (const candidate of rowArray(data, 'Daily Nine scorecard')) {
    const row = record(candidate, 'scorecard row');
    const slot = slots[positiveSafeInteger(row.pitch_number, 'pitch_number') - 1];
    if (!slot) invalid('Unexpected scorecard slot.');
    slot.push(row);
  }
  return slots.map(decodeAtBatSource);
}

function atBatParams(query: DailyNineAtBatComparisonQuery) {
  return {
    p_puzzle_id: query.puzzleId,
    p_puzzle_date: query.puzzleDate,
    p_puzzle_number: query.puzzleNumber,
    p_ruleset_version: query.rulesetVersion,
    p_pitch_number: query.pitchNumber,
    p_excluded_result_id: query.excludedResultId ?? null,
  };
}

function completedParams(key: DailyNineComparisonKey) {
  return {
    p_puzzle_id: key.puzzleId,
    p_puzzle_date: key.puzzleDate,
    p_puzzle_number: key.puzzleNumber,
    p_ruleset_version: key.rulesetVersion,
    p_excluded_result_id: key.excludedResultId ?? null,
  };
}

function decodeAtBatSource(value: unknown): DailyNineAtBatComparisonSource {
  const scoreBuckets = decodeScoreBuckets(value, 'Daily Nine at-bat comparison');
  let resolvedAtBatCount = 0;
  let awardedPointsSum = 0;

  for (const bucket of scoreBuckets) {
    resolvedAtBatCount = nonNegativeSafeInteger(
      resolvedAtBatCount + bucket.count,
      'resolved-at-bat count',
    );
    awardedPointsSum = safeHalfPoint(
      awardedPointsSum + safeHalfPoint(
        bucket.points * bucket.count,
        'score bucket point sum',
      ),
      'awarded-points sum',
    );
  }

  return { resolvedAtBatCount, awardedPointsSum, scoreBuckets };
}

function decodeCompletedSource(value: unknown): DailyNineCompletedComparisonSource {
  return {
    scoreBuckets: decodeScoreBuckets(value, 'Daily Nine completed comparison'),
  };
}

function decodeScoreBuckets(value: unknown, field: string): DailyNineScoreBucket[] {
  return rowArray(value, field).map((candidate, index): DailyNineScoreBucket => {
    const row = record(candidate, `${field} row ${index}`);
    return {
      points: safeHalfPoint(row.points, `scoreBuckets[${index}].points`),
      count: positiveSafeInteger(row.result_count, `scoreBuckets[${index}].count`),
    };
  });
}

function rowArray(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) invalid(`${field} must return an array.`);
  return value;
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    invalid(`${field} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function positiveSafeInteger(value: unknown, field: string): number {
  const parsed = nonNegativeSafeInteger(value, field);
  if (parsed === 0) invalid(`${field} must be positive.`);
  return parsed;
}

function safeHalfPoint(value: unknown, field: string): number {
  const parsed = typeof value === 'number'
    ? value
    : typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value)
      ? Number(value)
      : Number.NaN;
  if (!Number.isFinite(parsed)
    || Math.abs(parsed) > Number.MAX_SAFE_INTEGER
    || !Number.isSafeInteger(parsed * 2)) {
    invalid(`${field} must be a safe half-point value.`);
  }
  return parsed;
}

function safeInteger(value: unknown, field: string): number {
  const parsed = typeof value === 'number'
    ? value
    : typeof value === 'string' && /^-?\d+$/.test(value)
      ? Number(value)
      : Number.NaN;
  if (!Number.isSafeInteger(parsed)) {
    invalid(`${field} must be a safe integer.`);
  }
  return parsed;
}

function nonNegativeSafeInteger(value: unknown, field: string): number {
  const parsed = safeInteger(value, field);
  if (parsed < 0) {
    invalid(`${field} must be a non-negative safe integer.`);
  }
  return parsed;
}

function throwQueryError(operation: string, error: { message: string }): never {
  throw new SupabaseDailyNineComparisonRepositoryError(
    'query',
    `Could not ${operation}: ${error.message}`,
  );
}

function invalid(message: string): never {
  throw new SupabaseDailyNineComparisonRepositoryError('invalid-row', message);
}
