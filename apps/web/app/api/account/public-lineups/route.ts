import { NextRequest, NextResponse } from 'next/server';
import {
  creatorAuthClient, creatorAuthConfiguration, creatorAuthResponse, inspectCreatorAccountSession,
} from '../../../serverCreatorAccountAuth';
import { communityLimited, isCommunityEnabled, myPublicLineups } from '../../../serverCommunity';

const fail = (error: string, status: number) => creatorAuthResponse(NextResponse.json({ error }, { status }));

// One private read binds the public rows and device progress to the same session.
// No client-supplied account, creator key or pagination, including on return.
export async function GET(request: NextRequest) {
  const config = creatorAuthConfiguration(request);
  if (!config || !isCommunityEnabled() || request.nextUrl.search) return fail('not_found', 404);
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if ((origin !== null && origin !== config.origin) || (site !== null && site !== 'same-origin')) {
    return fail('forbidden', 403);
  }
  if (communityLimited(request)) return fail('too_many_requests', 429);
  const auth = creatorAuthClient(request, config);
  try {
    const session = await inspectCreatorAccountSession(auth.client);
    if (session.kind === 'guest') return auth.finish(fail('authentication_required', 401));
    if (session.kind !== 'verified') return auth.finish(fail('unavailable', 503));
    const directory = await myPublicLineups(session.id);
    return auth.finish(NextResponse.json({ accountId: session.id, ...directory }));
  } catch {
    return auth.finish(fail('unavailable', 503));
  }
}
