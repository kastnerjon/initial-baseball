import { NextResponse } from 'next/server';
import {
  DAILY_ADMIN_AUTH_CHALLENGE, DailyAdminAuthorizationError, requireDailyAdminPrincipal,
} from '../../../../dailyAdminAuthorization';
import { isSameOriginDailyAdminMutation } from '../../../../dailyAdminRequestSecurity';
import { readDailyResultJsonBody } from '../../../../dailyResultRequestBody';
import { isAuthoritativeOriginalPrimaryReadEnabled } from '../../../../originalPrimaryReadAvailability';
import { createServerSupabaseClient } from '../../../../serverSupabaseClient';
import {
  OriginalPrimarySealError, previewOriginalPrimarySeal, sealApprovedOriginalPrimary,
} from '../../../../serverOriginalPrimarySealing';

const HEADERS = { 'cache-control': 'private, no-store' } as const;
function failure(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers: HEADERS });
}

/** Explicitly authorized future-primary seal; no automatic issuance or public clue response. */
export async function POST(request: Request): Promise<NextResponse> {
  if (!isAuthoritativeOriginalPrimaryReadEnabled()
      || process.env.ORIGINAL_PRIMARY_EDITOR_SEAL_ENABLED !== 'true') return failure(404, 'not_found');
  const site = request.headers.get('sec-fetch-site');
  if (!isSameOriginDailyAdminMutation(request) || (site !== null && site !== 'same-origin' && site !== 'none'))
    return failure(403, 'forbidden');
  if (new URL(request.url).search !== ''
      || request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json')
    return failure(415, 'invalid_content_type');

  let actorId: string;
  try { ({ actorId } = requireDailyAdminPrincipal(request.headers.get('authorization'))); }
  catch (error) {
    if (error instanceof DailyAdminAuthorizationError && error.kind === 'unauthorized') {
      const response = failure(401, 'authentication_required');
      response.headers.set('www-authenticate', DAILY_ADMIN_AUTH_CHALLENGE);
      return response;
    }
    return failure(503, 'unavailable');
  }

  const body = await readDailyResultJsonBody(request, 2048);
  if (!body.ok) return failure(body.error === 'payload_too_large' ? 413 : 400, 'invalid_request');
  if (!body.value || typeof body.value !== 'object' || Array.isArray(body.value))
    return failure(400, 'invalid_request');
  const input = body.value as Record<string, unknown>;
  if (typeof input.puzzleDate !== 'string') return failure(400, 'invalid_request');
  try {
    if (input.action === 'preview' && Object.keys(input).length === 2) {
      const result = await previewOriginalPrimarySeal(createServerSupabaseClient(), input.puzzleDate);
      return NextResponse.json(result, { headers: HEADERS });
    }
    if (input.action !== 'seal' || Object.keys(input).length !== 5
        || typeof input.expectedRevision !== 'number' || typeof input.puzzleId !== 'string'
        || typeof input.digest !== 'string') return failure(400, 'invalid_request');
    const result = await sealApprovedOriginalPrimary(createServerSupabaseClient(), {
      puzzleDate: input.puzzleDate, puzzleId: input.puzzleId,
      expectedRevision: input.expectedRevision, digest: input.digest,
    }, actorId);
    return NextResponse.json(result, { status: result.status === 'created' ? 201 : 200, headers: HEADERS });
  } catch (error) {
    if (error instanceof OriginalPrimarySealError)
      return failure(error.kind === 'invalid' ? 400 : error.kind === 'conflict' ? 409 : 503,
        error.kind === 'invalid' ? 'invalid_request' : error.kind === 'conflict' ? 'editorial_conflict' : 'unavailable');
    return failure(503, 'unavailable');
  }
}
