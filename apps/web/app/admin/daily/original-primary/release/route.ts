import { DailyChatOpsAuthorizationError, requireDailyChatOpsPrincipal } from '../../../../dailyChatOpsAuthorization';
import { isSameOriginDailyAdminMutation } from '../../../../dailyAdminRequestSecurity';
import { requiredPrimaryStart, requiredPreparedPrimaryStart } from '../../../../forwardPrimaryPolicy';
import { getPacificDailyDateString } from '../../../../getPacificDailyDateString';
import { ensureReleasedOriginalPrimary } from '../../../../serverAuthoritativeOriginalPrimary';
import { createServerSupabaseClient } from '../../../../serverSupabaseClient';

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginDailyAdminMutation(request)) {
    return response({ error: 'Cross-origin request rejected.' }, 403);
  }

  try {
    requireDailyChatOpsPrincipal(request.headers.get('authorization'), {
      DAILY_CHATOPS_TOKEN: process.env.ORIGINAL_PRIMARY_RELEASE_TOKEN,
    });
    if (new URL(request.url).search || await hasReleaseBody(request)) {
      return response({ error: 'Release does not accept parameters.' }, 400);
    }

    const requiredFrom = requiredPrimaryStart();
    const today = getPacificDailyDateString(new Date());
    if (requiredPreparedPrimaryStart() !== null || requiredFrom === null || today < requiredFrom) {
      return response({ status: 'inactive' }, 200);
    }

    await ensureReleasedOriginalPrimary(createServerSupabaseClient(), today, requiredFrom);
    return response({ status: 'released', puzzleDate: today }, 200);
  } catch (error) {
    if (error instanceof DailyChatOpsAuthorizationError && error.kind === 'unauthorized') {
      return response({ error: 'Scheduler credentials required.' }, 401);
    }
    console.error(JSON.stringify({ event: 'original-primary-scheduled-release-unavailable' }));
    return response({ error: 'Scheduled release is temporarily unavailable.' }, 503);
  }
}

async function hasReleaseBody(request: Request): Promise<boolean> {
  if (request.body === null) return false;
  // Hosted adapters can expose a stream even for a bodyless POST.
  const reader = request.body.getReader();
  try {
    const firstChunk = await reader.read();
    if (firstChunk.done) return false;
    await reader.cancel();
    return true;
  } finally {
    reader.releaseLock();
  }
}

function response(value: unknown, status: number): Response {
  return Response.json(value, { status, headers: { 'cache-control': 'private, no-store' } });
}
