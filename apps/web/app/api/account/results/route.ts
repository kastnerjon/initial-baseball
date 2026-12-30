import { primaryDailyAccountCheckpointsEnabled } from '../../../primaryDailyAccountCheckpointService';
import { canonicalCustomAttemptsEnabled } from '../../../serverCanonicalCustomAttempt';
import { readDiscoverCompletions } from '../../../serverDiscoverCompletions';
import { primarySignedCutover } from '../../../primarySignedCohort';
import { NextRequest, NextResponse } from 'next/server';
import { creatorAuthClient, creatorAuthConfiguration, creatorAuthResponse,
  inspectCreatorAccountSession } from '../../../serverCreatorAccountAuth';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
import { isValidAccountResultsCursor, listVerifiedAccountGameResults } from '../../../serverAccountGameResults';

const fail = (error: string, status: number) => creatorAuthResponse(NextResponse.json({ error }, { status }));

// Include compact finish identities outside the first page so an old device
// shortcut cannot resurrect a completed lineup. Failure must not hide history.
async function navigation(owner: string) {
  try {
    const primary = primaryDailyAccountCheckpointsEnabled() && primarySignedCutover() !== null;
    const custom = canonicalCustomAttemptsEnabled() && process.env.CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED === 'true';
    if (!primary && !custom) return undefined;
    return await readDiscoverCompletions(owner);
  } catch { return null; }
}

/** Shared private results read, independent of lineup visibility or origin. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  if (process.env.ACCOUNT_GAME_RESULTS_ENABLED !== 'true') return fail('not_found', 404);
  const config = creatorAuthConfiguration(request);
  const keys = [...request.nextUrl.searchParams.keys()];
  const cursor = request.nextUrl.searchParams.get('cursor');
  if (!config || keys.length > 1 || (keys.length === 1
    && (keys[0] !== 'cursor' || !isValidAccountResultsCursor(cursor)))) return fail('not_found', 404);
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if ((origin !== null && origin !== request.nextUrl.origin) || (site !== null && site !== 'same-origin')) return fail('forbidden', 403);
  const auth = creatorAuthClient(request, config);
  const session = await inspectCreatorAccountSession(auth.client);
  if (session.kind === 'unavailable') return auth.finish(fail('results_unavailable', 503));
  if (session.kind !== 'verified') return auth.finish(fail('authentication_required', 401));
  // Existing account profile stale-tab convention. Never selects the owner.
  if (request.headers.get('x-expected-account-id') !== session.id) return auth.finish(fail('account_changed', 409));
  try {
    const [page, progress] = await Promise.all([
      listVerifiedAccountGameResults(createServerSupabaseClient(), session.id, cursor),
      cursor === null ? navigation(session.id) : undefined,
    ]);
    return auth.finish(NextResponse.json({ ...page, progress }));
  } catch { return auth.finish(fail('results_unavailable', 503)); }
}
