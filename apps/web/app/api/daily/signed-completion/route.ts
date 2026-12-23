import { NextResponse } from 'next/server';
import { readDailyResultJsonBody } from '../../../dailyResultRequestBody';
import { handlePrimarySignedGameRequest } from '../../../serverPrimarySignedGameTransport';

const fail = (status: number) => NextResponse.json({ error: 'invalid_request' },
  { status, headers: { 'cache-control': 'private, no-store' } });

/** Existing gameplay owns the terminal proof. No client-submitted score or owner. */
export async function POST(request: Request): Promise<NextResponse> {
  const body = await readDailyResultJsonBody(request, 8192);
  if (!body.ok) return fail(body.error === 'payload_too_large' ? 413 : 400);
  const input = body.value;
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1
    || !('progressionToken' in input) || typeof input.progressionToken !== 'string'
    || !input.progressionToken.startsWith('primary-daily-signed-attempt-v1.') || input.progressionToken.length > 4096) return fail(400);
  try {
    return await handlePrimarySignedGameRequest(request, 'complete', { progressionToken: input.progressionToken }) ?? fail(409);
  } catch { return fail(503); }
}
