import 'server-only';
import {
  DAILY_NINE_COMPARISON_API_SCHEMA_VERSION,
  type DailyNineComparisonApiErrorResponse,
  type DailyNineComparisonApiSuccess,
} from '@initial-baseball/shared';
import type { readDailyNineResults } from './serverDailyNineComparison';
import { NextResponse } from 'next/server';
import { DailyRuntimeRequestError } from './dailyRuntimeService';
import { DailyNineComparisonRequestError } from './dailyNineComparisonReadService';
import { ServerSupabaseConfigurationError } from './serverSupabaseClient';
import { SupabaseDailyNineComparisonRepositoryError } from './supabaseDailyNineComparisonRepository';
import {
  DAILY_NINE_COMPARISON_TIMING_STAGES,
  type DailyNineComparisonStageTimings,
} from './dailyNineComparisonTiming';

export type DailyNineComparisonTimingKind = 'at-bat' | 'completed';

export { isDailyNineComparisonReadApiEnabled } from './dailyNineComparisonReadFlag';

export function dailyNineComparisonPrivateJson(
  value: Awaited<ReturnType<typeof readDailyNineResults>> | DailyNineComparisonApiSuccess[] | DailyNineComparisonApiSuccess | DailyNineComparisonApiErrorResponse,
  status = 200,
): NextResponse {
  const response = NextResponse.json(value, { status });
  response.headers.set('cache-control', 'private, no-store');
  return response;
}

export function withDailyNineComparisonTiming(
  response: NextResponse,
  startedAt: number,
  kind: DailyNineComparisonTimingKind,
  stageTimings: DailyNineComparisonStageTimings = {},
): NextResponse {
  const metric = kind === 'at-bat'
    ? 'daily-comparison-at-bat'
    : 'daily-comparison-completed';
  const metrics = [
    `${metric};dur=${timingDuration(Date.now() - startedAt)}`,
  ];
  for (const stage of DAILY_NINE_COMPARISON_TIMING_STAGES) {
    const duration = stageTimings[stage];
    if (duration === undefined) continue;
    metrics.push(`daily-comparison-${stage};dur=${timingDuration(duration)}`);
  }
  response.headers.set('server-timing', metrics.join(', '));
  return response;
}

function timingDuration(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

export function dailyNineComparisonDisabledResponse(): NextResponse {
  return errorResponse('comparison_unavailable', 404);
}

export function mapDailyNineComparisonRouteError(error: unknown): NextResponse {
  if (error instanceof DailyNineComparisonRequestError) {
    return errorResponse(error.code, error.code === 'invalid_puzzle' ? 404 : 400);
  }

  if (error instanceof DailyRuntimeRequestError) {
    return errorResponse('invalid_puzzle', 404);
  }

  if (
    error instanceof ServerSupabaseConfigurationError
    || error instanceof SupabaseDailyNineComparisonRepositoryError
  ) {
    return errorResponse('comparison_unavailable', 503);
  }

  return errorResponse('comparison_unavailable', 500);
}

function errorResponse(
  error: DailyNineComparisonApiErrorResponse['error'],
  status: number,
): NextResponse {
  return dailyNineComparisonPrivateJson({
    schemaVersion: DAILY_NINE_COMPARISON_API_SCHEMA_VERSION,
    error,
  }, status);
}
