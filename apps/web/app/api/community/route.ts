import { NextRequest, NextResponse } from 'next/server';
import {
  creatorAuthClient, creatorAuthConfiguration, creatorAuthResponse, sameOriginPost, verifiedCreatorAccount,
} from '../../serverCreatorAccountAuth';
import { communityLimited, creatorDirectory, creatorKey, isCommunityEnabled, manageCommunity, parseCommunityCommand, readCommunity } from '../../serverCommunity';
import { isOfficialDailyArchiveVisible } from '../../serverOfficialDailyArchiveSection';
import { readDiscoverHighlights, readRankedLineups } from '../../serverDiscoverHighlights';
import { readDailyResultJsonBody } from '../../dailyResultRequestBody';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => creatorAuthResponse(NextResponse.json(body, { status }));
const failed = (status: number) => reply({ error: 'unavailable' }, status);

export async function GET(request: NextRequest) {
  if (!isCommunityEnabled() || !creatorAuthConfiguration(request)) return failed(404);
  const params = request.nextUrl.searchParams;
  const view = params.get('view');
  if ((view === 'highlights' || view === 'ranked') && Array.from(params.keys()).length === 1) {
    if (!isOfficialDailyArchiveVisible() ||
      (view === 'ranked' && process.env.DISCOVER_RANKED_LINEUPS_ENABLED !== 'true')) return failed(404);
    if (communityLimited(request)) return failed(429);
    try { return reply(await (view === 'ranked' ? readRankedLineups(request.signal) : readDiscoverHighlights())); }
    catch { return failed(503); }
  }
  const key = params.get('creator');
  const browse = view === 'creators';
  if (request.nextUrl.search && (!browse || (key !== null && !creatorKey(key))
      || Array.from(params.keys()).length !== (key === null ? 1 : 2))) return failed(404);
  if (communityLimited(request)) return failed(429);
  try { return reply(browse ? await creatorDirectory(key) : await readCommunity()); }
  catch { return failed(503); }
}

export async function POST(request: NextRequest) {
  if (!isCommunityEnabled()) return failed(404);
  const config = creatorAuthConfiguration(request);
  if (!config || !sameOriginPost(request)) return failed(403);
  if (communityLimited(request)) return failed(429);
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json')
    return failed(415);
  const body = await readDailyResultJsonBody(request, 1024);
  const command = body.ok && parseCommunityCommand(body.value);
  if (!command) return failed(400);
  const auth = creatorAuthClient(request, config);
  try {
    const account = await verifiedCreatorAccount(auth.client);
    if (!account) return auth.finish(failed(401));
    const result = await manageCommunity(command, account.id);
    if (typeof result === 'string' && result !== 'ok') {
      const status = { limit: 429, blocked: 403, duplicate: 422, missing: 404, stale: 409 }[result];
      return auth.finish(reply({ error: result }, status));
    }
    return auth.finish(reply(result === 'ok' ? { ok: true } : result));
  } catch { return auth.finish(failed(503)); }
}
