'use client';

import {
  DAILY_NINE_COMPARISON_API_SCHEMA_VERSION,
  POINTS_V4_DAILY_RULESET_VERSION,
  isDailyNineComparisonApiRulesetVersion,
  type DailyNineAtBatComparisonApiResponse,
  type DailyNineComparisonApiErrorCode,
  type DailyNineComparisonApiFreshness,
  type DailyNineComparisonApiKey,
  type DailyNineCompletedComparisonApiResponse,
} from '@initial-baseball/shared';
import { isArchiveDailyPuzzleId } from './dailyModeStorage';
import { isSecondaryOfficialDailyEditionId } from './dailyGameplayPersistenceAuthority';

export type DailyNineAtBatComparisonRequestKey = DailyNineComparisonApiKey & {
  kind: 'at-bat';
  pitchNumber: number;
};

export type DailyNineCompletedComparisonRequestKey = DailyNineComparisonApiKey & {
  kind: 'completed';
};

type ComparisonHttpResponse = {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
};

type ComparisonRequest = (
  input: string,
  init: { method: 'GET'; cache: 'no-store'; signal: AbortSignal },
) => Promise<ComparisonHttpResponse>;

export type DailyNineComparisonClientErrorKind =
  | 'http'
  | 'invalid_response'
  | 'identity_mismatch';

export class DailyNineComparisonClientError extends Error {
  constructor(
    public readonly kind: DailyNineComparisonClientErrorKind,
    message: string,
    public readonly status: number | null = null,
    public readonly code: DailyNineComparisonApiErrorCode | null = null,
  ) {
    super(message);
    this.name = 'DailyNineComparisonClientError';
  }
}

export function createBrowserDailyNineComparisonClient() {
  return createDailyNineComparisonClient({ request: (input, init) => fetch(input, init) });
}

export function createDailyNineComparisonClient({ request }: { request: ComparisonRequest }) {
  async function readCompleted(
    key: DailyNineCompletedComparisonRequestKey,
    signal: AbortSignal,
  ): Promise<DailyNineCompletedComparisonApiResponse> {
    const response = await request(completedPath(key), requestInit(signal));
    if (!response.ok) throwHttpError(response.status, await readOptionalPayload(response));
    const decoded = decodeCompletedResponse(await readPayload(response));
    if (!sameBaseIdentity(key, decoded.comparison)) identityMismatch();
    return decoded;
  }

  async function readSlots(key: DailyNineComparisonApiKey, signal: AbortSignal, results: boolean) {
    if (isSecondaryOfficialDailyEditionId(key.puzzleId)) identityMismatch();
    const params = new URLSearchParams({ date: key.puzzleDate, ruleset: key.rulesetVersion, pitch: 'all' });
    if (results || isArchiveDailyPuzzleId(key.puzzleId)) params.set('puzzleId', key.puzzleId);
    if (results) params.set('include', 'completed');
    appendExcludedResultId(params, key.excludedResultId);
    const response = await request('/api/daily/comparison/at-bat?' + params, requestInit(signal));
    if (!response.ok) throwHttpError(response.status, await readOptionalPayload(response));
    return readPayload(response);
  }

  return {
    readCompleted,
    async readScorecard(key: DailyNineComparisonApiKey, signal: AbortSignal) {
      return decodeSlots(key, await readSlots(key, signal, false));
    },

    async readResults(key: DailyNineComparisonApiKey, signal: AbortSignal) {
      if (key.rulesetVersion !== POINTS_V4_DAILY_RULESET_VERSION) identityMismatch();
      const body = await readSlots(key, signal, true);
      // Older deployments ignore include. Keep their valid scorecard and fetch only the total.
      if (Array.isArray(body)) {
        const scorecard = decodeSlots(key, body);
        signal.throwIfAborted();
        const completed = await readCompleted({ ...key, kind: 'completed' }, signal).catch(() => null);
        return { scorecard, completed };
      }
      const payload = object(body, 'results');
      const scorecard = decodePart(() => decodeSlots(key, payload.scorecard));
      const completed = decodePart(() => {
        const result = decodeCompletedResponse(payload.completed);
        if (!sameBaseIdentity(key, result.comparison)) identityMismatch();
        return result;
      });
      return { scorecard, completed };
    },

    async readAtBat(
      key: DailyNineAtBatComparisonRequestKey,
      signal: AbortSignal,
    ): Promise<DailyNineAtBatComparisonApiResponse> {
      const response = await request(atBatPath(key), requestInit(signal));
      if (!response.ok) throwHttpError(response.status, await readOptionalPayload(response));
      const decoded = decodeAtBatResponse(await readPayload(response));
      if (!sameBaseIdentity(key, decoded.comparison)
        || key.pitchNumber !== decoded.comparison.pitchNumber) identityMismatch();
      return decoded;
    },
  };
}

// An invalid/missing part must never blank the other independently validated result.
function decodePart<T>(decode: () => T): T | null {
  try { return decode(); }
  catch (error) {
    if (error instanceof DailyNineComparisonClientError) return null;
    throw error;
  }
}

function decodeSlots(key: DailyNineComparisonApiKey, rows: unknown) {
  if (!Array.isArray(rows) || rows.length !== 9) invalidResponse('Expected nine at-bats.');
  return rows.map((row, index) => {
    const { comparison } = decodeAtBatResponse(row);
    if (!sameBaseIdentity(key, comparison) || comparison.pitchNumber !== index + 1) identityMismatch();
    return comparison;
  });
}

function requestInit(signal: AbortSignal) {
  return { method: 'GET' as const, cache: 'no-store' as const, signal };
}

function atBatPath(key: DailyNineAtBatComparisonRequestKey): string {
  const search = new URLSearchParams({
    date: key.puzzleDate,
    ruleset: key.rulesetVersion,
    pitch: String(key.pitchNumber),
  });
  return comparisonPath(key, search);
}

function completedPath(key: DailyNineCompletedComparisonRequestKey): string {
  return comparisonPath(key, new URLSearchParams({ date: key.puzzleDate, ruleset: key.rulesetVersion }));
}

function comparisonPath(key: DailyNineAtBatComparisonRequestKey | DailyNineCompletedComparisonRequestKey, search: URLSearchParams): string {
  if (isSecondaryOfficialDailyEditionId(key.puzzleId)) {
    // The HttpOnly credential is scoped to the exact edition API path.
    if (key.excludedResultId !== undefined) invalidResponse('Secondary exclusion is server-owned.');
    return `/api/daily/editions/${encodeURIComponent(key.puzzleId)}/comparison/${key.kind}?${search}`;
  }
  if (isArchiveDailyPuzzleId(key.puzzleId)) search.set('puzzleId', key.puzzleId);
  appendExcludedResultId(search, key.excludedResultId);
  return `/api/daily/comparison/${key.kind}?${search}`;
}

function appendExcludedResultId(search: URLSearchParams, excludedResultId?: string): void {
  if (excludedResultId !== undefined) search.set('excludeResultId', excludedResultId);
}

async function readPayload(response: ComparisonHttpResponse): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    invalidResponse('Daily Nine comparison response is not valid JSON.');
  }
}

async function readOptionalPayload(response: ComparisonHttpResponse): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function decodeAtBatResponse(value: unknown): DailyNineAtBatComparisonApiResponse {
  const { comparison, freshness } = decodeEnvelope(value, 'at-bat');
  const scoreHistogram = decodeOptionalScoreHistogram(comparison.scoreHistogram);
  return {
    schemaVersion: DAILY_NINE_COMPARISON_API_SCHEMA_VERSION,
    kind: 'at-bat',
    comparison: {
      ...decodeBaseKey(comparison),
      pitchNumber: positiveSafeInteger(comparison.pitchNumber, 'pitchNumber'),
      resolvedAtBatCount: nonNegativeSafeInteger(
        comparison.resolvedAtBatCount,
        'resolvedAtBatCount',
      ),
      averagePoints: nullableNonNegativeFiniteNumber(comparison.averagePoints, 'averagePoints'),
      ...(scoreHistogram === undefined ? {} : { scoreHistogram }),
    },
    freshness,
  };
}

function decodeCompletedResponse(value: unknown): DailyNineCompletedComparisonApiResponse {
  const { comparison, freshness } = decodeEnvelope(value, 'completed');
  if (!Array.isArray(comparison.scoreHistogram)) {
    invalidResponse('Daily Nine comparison scoreHistogram must be an array.');
  }
  return {
    schemaVersion: DAILY_NINE_COMPARISON_API_SCHEMA_VERSION,
    kind: 'completed',
    comparison: {
      ...decodeBaseKey(comparison),
      completedGameCount: nonNegativeSafeInteger(
        comparison.completedGameCount,
        'completedGameCount',
      ),
      averageTotalPoints: nullableNonNegativeFiniteNumber(
        comparison.averageTotalPoints,
        'averageTotalPoints',
      ),
      scoreHistogram: comparison.scoreHistogram.map((count, index) =>
        nonNegativeSafeInteger(count, `scoreHistogram[${index}]`)),
    },
    freshness,
  };
}

function decodeEnvelope(value: unknown, kind: 'at-bat' | 'completed') {
  const record = object(value, 'response');
  if (record.schemaVersion !== DAILY_NINE_COMPARISON_API_SCHEMA_VERSION) {
    invalidResponse('Daily Nine comparison response has an unsupported schema version.');
  }
  if (record.kind !== kind) {
    invalidResponse(`Daily Nine comparison response kind must be ${kind}.`);
  }
  return {
    comparison: object(record.comparison, 'comparison'),
    freshness: decodeFreshness(record.freshness),
  };
}

function decodeBaseKey(value: Record<string, unknown>): DailyNineComparisonApiKey {
  const excludedResultId = optionalResultId(value.excludedResultId);
  return {
    puzzleId: nonEmptyString(value.puzzleId, 'puzzleId'),
    puzzleDate: nonEmptyString(value.puzzleDate, 'puzzleDate'),
    puzzleNumber: positiveSafeInteger(value.puzzleNumber, 'puzzleNumber'),
    rulesetVersion: requireComparisonRuleset(value.rulesetVersion),
    ...(excludedResultId === undefined ? {} : { excludedResultId }),
  };
}

function decodeFreshness(value: unknown): DailyNineComparisonApiFreshness {
  const record = object(value, 'freshness');
  const sourceReadAt = nonEmptyString(record.sourceReadAt, 'freshness.sourceReadAt');
  if (!Number.isFinite(Date.parse(sourceReadAt))) {
    invalidResponse('Daily Nine comparison freshness.sourceReadAt must be a timestamp.');
  }
  if (record.cacheStatus !== 'live' && record.cacheStatus !== 'cached') {
    invalidResponse('Daily Nine comparison freshness.cacheStatus is invalid.');
  }
  return { sourceReadAt, cacheStatus: record.cacheStatus };
}

function sameBaseIdentity(
  expected: DailyNineComparisonApiKey,
  actual: DailyNineComparisonApiKey,
): boolean {
  return expected.puzzleId === actual.puzzleId
    && expected.puzzleDate === actual.puzzleDate
    && expected.puzzleNumber === actual.puzzleNumber
    && expected.rulesetVersion === actual.rulesetVersion
    && expected.excludedResultId === actual.excludedResultId;
}

function throwHttpError(status: number, payload: unknown): never {
  throw new DailyNineComparisonClientError(
    'http',
    `Daily Nine comparison request failed with ${status}.`,
    status,
    decodeErrorCode(payload),
  );
}

function decodeErrorCode(value: unknown): DailyNineComparisonApiErrorCode | null {
  if (!isObject(value)
    || value.schemaVersion !== DAILY_NINE_COMPARISON_API_SCHEMA_VERSION) return null;
  return value.error === 'invalid_request'
    || value.error === 'invalid_puzzle'
    || value.error === 'unsupported_ruleset'
    || value.error === 'comparison_unavailable'
    ? value.error
    : null;
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (!isObject(value)) invalidResponse(`Daily Nine comparison ${field} must be an object.`);
  return value;
}

function nonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    invalidResponse(`Daily Nine comparison ${field} must be a non-empty string.`);
  }
  return value;
}

function optionalResultId(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    invalidResponse('Daily Nine comparison excludedResultId is invalid.');
  }
  return value;
}

function decodeOptionalScoreHistogram(value: unknown): number[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    invalidResponse('Daily Nine comparison scoreHistogram must be an array.');
  }
  return value.map((count, index) =>
    nonNegativeSafeInteger(count, `scoreHistogram[${index}]`));
}

function positiveSafeInteger(value: unknown, field: string): number {
  const parsed = nonNegativeSafeInteger(value, field);
  if (parsed === 0) invalidResponse(`Daily Nine comparison ${field} must be positive.`);
  return parsed;
}

function nonNegativeSafeInteger(value: unknown, field: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    invalidResponse(`Daily Nine comparison ${field} must be a non-negative safe integer.`);
  }
  return value as number;
}

function nullableNonNegativeFiniteNumber(value: unknown, field: string): number | null {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    invalidResponse(`Daily Nine comparison ${field} must be null or a non-negative number.`);
  }
  return value;
}

function requireComparisonRuleset(value: unknown): DailyNineComparisonApiKey['rulesetVersion'] {
  if (!isDailyNineComparisonApiRulesetVersion(value)) {
    invalidResponse('Daily Nine browser comparison ruleset is unsupported.');
  }
  return value;
}

function identityMismatch(): never {
  throw new DailyNineComparisonClientError(
    'identity_mismatch',
    'Daily Nine comparison response does not match the requested puzzle identity.',
  );
}

function invalidResponse(message: string): never {
  throw new DailyNineComparisonClientError('invalid_response', message);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
