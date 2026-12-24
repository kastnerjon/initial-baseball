import { NextRequest, NextResponse } from 'next/server';
import { creatorAuthClient, creatorAuthConfiguration, creatorAuthResponse, verifiedCreatorAccount, inspectCreatorAccountIdentity } from '../../../serverCreatorAccountAuth';

export async function GET(request: NextRequest) {
  const config = creatorAuthConfiguration(request);
  if (!config) return creatorAuthResponse(NextResponse.json({ error: 'not_found' }, { status: 404 }));
  const query = request.nextUrl.searchParams;
  const identityView = query.get('view') === 'identity';
  if (query.size !== 0 && (!identityView || query.size !== 1)) {
    return creatorAuthResponse(NextResponse.json({ error: 'invalid_request' }, { status: 400 }));
  }
  const origin = request.headers.get('origin');
  if (identityView && origin !== null && origin !== config.origin) {
    return creatorAuthResponse(NextResponse.json({ error: 'forbidden' }, { status: 403 }));
  }
  const auth = creatorAuthClient(request, config);
  if (identityView) {
    const observed = await inspectCreatorAccountIdentity(auth.client);
    if (observed.kind === 'unavailable') return auth.finish(NextResponse.json({ error: 'account_unavailable' }, { status: 503 }));
    return auth.finish(NextResponse.json(observed.kind === 'verified'
      ? { accountId: observed.id, email: observed.email } : { accountId: null, email: null }));
  }
  const account = await verifiedCreatorAccount(auth.client);
  return auth.finish(NextResponse.json({ accountId: account?.id ?? null }));
}
