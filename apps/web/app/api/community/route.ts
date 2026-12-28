import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  creatorAuthClient, creatorAuthConfiguration, creatorAuthResponse, sameOriginPost, verifiedCreatorAccount,
} from '../../serverCreatorAccountAuth';
import { creatorDirectory, creatorKey, isCommunityEnabled, manageCommunity, parseCommunityCommand, readCommunity } from '../../serverCommunity';
import { readDailyResultJsonBody } from '../../dailyResultRequestBody';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => creatorAuthResponse(NextResponse.json(body, { status }));
const failed = (status: number) => reply({ error: 'unavailable' }, status);

// Best-effort per-instance burst guard before Auth or service RPCs. Durable account limits live in SQL.
// Only use the platform-supplied address, discard the in-memory buckets each minute.
const hits = new Map<string, number>();
let windowId = 0;
function limited(request: NextRequest) {
  const ip = process.env.VERCEL === '1' && request.headers.get('x-vercel-forwarded-for');
  if (!ip) return false;
  const minute = Math.floor(Date.now() / 60000);
  if (minute !== windowId) { hits.clear(); windowId = minute; }
  const key = createHash('sha256').update(minute + request.method + ip).digest('hex');
  const n = (hits.get(key) ?? 0) + 1;
  if (n === 1 && hits.size >= 4096) return true;
  hits.set(key, n);
  return n > 60;
}

export async function GET(request: NextRequest) {
  if (!isCommunityEnabled() || !creatorAuthConfiguration(request)) return failed(404);
  const params = request.nextUrl.searchParams;
  const key = params.get('creator');
  const browse = params.get('view') === 'creators';
  if (request.nextUrl.search && (!browse || (key !== null && !creatorKey(key))
      || Array.from(params.keys()).length !== (key === null ? 1 : 2))) return failed(404);
  if (limited(request)) return failed(429);
  try { return reply(browse ? await creatorDirectory(key) : await readCommunity()); }
  catch { return failed(503); }
}

export async function POST(request: NextRequest) {
  if (!isCommunityEnabled()) return failed(404);
  const config = creatorAuthConfiguration(request);
  if (!config || !sameOriginPost(request)) return failed(403);
  if (limited(request)) return failed(429);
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
