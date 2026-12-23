import { NextResponse } from 'next/server';
import { DailyRuntimeRequestError } from '../../../dailyRuntimeService';
import { dailyRuntime } from '../../../serverCanonicalRuntime';
import { handlePrimarySignedGameRequest } from '../../../serverPrimarySignedGameTransport';

export async function POST(request: Request): Promise<NextResponse> {
  const startedAt = Date.now();
  try {
    const body = await request.json() as Record<string, unknown>;
    const giveUp = body.giveUp === true;
    const submittedPlayerId = typeof body.submittedPlayerId === 'string' ? body.submittedPlayerId : undefined;
    const input = {
      progressionToken: requireProgressionToken(body.progressionToken),
      ...(submittedPlayerId === undefined ? {} : { submittedPlayerId }),
      ...(giveUp ? { giveUp: true as const } : {}),
    };
    const signed = await handlePrimarySignedGameRequest(request, 'resolve', input);
    return withResolveTiming(signed ?? privateJson(await dailyRuntime.resolveAtBat(input)), startedAt);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid Daily resolution request.';
    return withResolveTiming(
      privateJson({ error: message }, { status: error instanceof DailyRuntimeRequestError ? 400 : 500 }),
      startedAt,
    );
  }
}
function requireProgressionToken(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 4096) throw new DailyRuntimeRequestError('progressionToken is required.');
  return value;
}
function privateJson(value: unknown, init?: ResponseInit): NextResponse {
  const response = NextResponse.json(value, init); response.headers.set('cache-control', 'private, no-store'); return response;
}
function withResolveTiming(response: NextResponse, startedAt: number): NextResponse {
  response.headers.set('server-timing', `daily-resolve;dur=${Math.max(0, Date.now() - startedAt)}`);
  return response;
}
