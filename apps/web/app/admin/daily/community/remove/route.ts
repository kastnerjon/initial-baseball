import { DailyAdminAuthorizationError, DAILY_ADMIN_AUTH_CHALLENGE } from '../../../../dailyAdminAuthorization';
import { readBoundedDailyAdminFormText } from '../../../../dailyAdminBoundedForm';
import { isFirstPartyDailyAdminForm } from '../../../../dailyAdminRequestSecurity';
import { communityAdmin } from '../../../../serverCommunityAdmin';

const cache = { 'Cache-Control': 'private, no-store' };

export async function POST(request: Request) {
  const url = new URL(request.url);
  if (!isFirstPartyDailyAdminForm(request) || request.headers.get('origin') !== url.origin)
    return new Response('Forbidden', { status: 403, headers: cache });
  if (url.search || !/^application\/x-www-form-urlencoded(?:;\s*charset=utf-8)?$/i.test(
    request.headers.get('content-type') ?? '',
  )) return new Response('Invalid request', { status: 400, headers: cache });

  try {
    const admin = communityAdmin(request.headers.get('authorization'));
    const body = await readBoundedDailyAdminFormText(request, 512);
    const result = body === null ? 'invalid' : await admin.hide(body);
    if (result === 'invalid') return new Response('Invalid request', { status: 400, headers: cache });
    return new Response(null, { status: 303, headers: {
      ...cache, Location: '/admin/daily/community?result=' + result,
    } });
  } catch (error) {
    if (error instanceof DailyAdminAuthorizationError && error.kind === 'unauthorized')
      return new Response('Admin credentials required', {
        status: 401, headers: { ...cache, 'WWW-Authenticate': DAILY_ADMIN_AUTH_CHALLENGE },
      });
    return new Response('Could not confirm removal. Refresh the community list before retrying.',
      { status: 503, headers: cache });
  }
}
