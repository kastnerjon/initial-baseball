import { NextRequest, NextResponse } from 'next/server';
import { creatorAuthClient, creatorAuthConfiguration, creatorAuthResponse,
  inspectCreatorAccountSession, sameOriginPost } from '../../../serverCreatorAccountAuth';
import { readDailyResultJsonBody } from '../../../dailyResultRequestBody';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
import { parseNamedAccountProfile } from '../../../accountProfile';
import { accountProfileEnabled, readAccountProfile, saveAccountProfile } from '../../../serverAccountProfile';

const fail = (error: string, status: number) => creatorAuthResponse(NextResponse.json({ error }, { status }));

async function handle(request: NextRequest, write: boolean): Promise<NextResponse> {
  if (!accountProfileEnabled()) return fail('not_found', 404);
  const config = creatorAuthConfiguration(request);
  if (!config || request.nextUrl.search !== '') return fail('not_found', 404);
  const origin = request.headers.get('origin');
  if (write ? !sameOriginPost(request) : origin !== null && origin !== request.nextUrl.origin) {
    return fail('forbidden', 403);
  }
  if (write && request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
    return fail('invalid_request', 400);
  }
  const auth = creatorAuthClient(request, config);
  const session = await inspectCreatorAccountSession(auth.client);
  if (session.kind === 'unavailable') return auth.finish(fail('profile_unavailable', 503));
  if (session.kind !== 'verified') return auth.finish(fail('authentication_required', 401));
  // Stale-tab fence only: never grants authority or selects a row.
  if (request.headers.get('x-expected-account-id') !== session.id) {
    return auth.finish(fail('account_changed', 409));
  }
  try {
    if (write) {
      const body = await readDailyResultJsonBody(request, 1024);
      const profile = body.ok ? parseNamedAccountProfile(body.value) : null;
      if (!profile) return auth.finish(fail('invalid_request', 400));
      const saved = await saveAccountProfile(createServerSupabaseClient(), session.id, profile);
      return auth.finish(NextResponse.json(saved));
    }
    return auth.finish(NextResponse.json(await readAccountProfile(createServerSupabaseClient(), session.id)));
  } catch {
    return auth.finish(fail('profile_unavailable', 503));
  }
}

export function GET(request: NextRequest) { return handle(request, false); }
export function POST(request: NextRequest) { return handle(request, true); }
