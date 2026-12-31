import { NextRequest, NextResponse } from 'next/server';
import {
  creatorAuthClient, creatorAuthConfiguration, creatorAuthResponse, inspectCreatorAccountSession,
} from '../../../../serverCreatorAccountAuth';
import { readDiscoverCompletions } from '../../../../serverDiscoverCompletions';
import { gameAuthCookieFingerprint } from '../../../../primaryGameRequestCredentials';

const fail = (error: string, status: number) => creatorAuthResponse(NextResponse.json({ error }, { status }));

export async function GET(request: NextRequest) {
  const config = creatorAuthConfiguration(request);
  if (!config || process.env.ACCOUNT_GAME_RESULTS_ENABLED !== 'true' || request.nextUrl.search) return fail('not_found', 404);
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if ((origin !== null && origin !== config.origin) || (site !== null && site !== 'same-origin')) return fail('forbidden', 403);
  let finish = creatorAuthResponse;
  try {
    if (gameAuthCookieFingerprint(request.headers.get('cookie')) === null) return fail('authentication_required', 401);
    const auth = creatorAuthClient(request, config);
    finish = auth.finish;
    const session = await inspectCreatorAccountSession(auth.client);
    if (session.kind === 'guest') return finish(fail('authentication_required', 401));
    if (session.kind !== 'verified') return finish(fail('results_unavailable', 503));
    return finish(NextResponse.json(await readDiscoverCompletions(session.id,
      request.headers.get('x-ib-discover-unplayed') === '1' ? config.origin : undefined)));
  } catch { return finish(fail('results_unavailable', 503)); }
}
