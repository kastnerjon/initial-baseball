import { readDailyResultJsonBody } from '../../../../dailyResultRequestBody';
import { processDailyNotification } from '../../../../serverDailyBatch';
import { createServerSupabaseClient } from '../../../../serverSupabaseClient';

export async function POST(request: Request): Promise<Response> {
  const headers = { 'Cache-Control': 'private, no-store' };
  const env = process.env;
  if (
    env.VERCEL_ENV !== 'preview' ||
    env.OFFICIAL_DAILY_BATCH_QA_ENABLED !== 'true' ||
    env.OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED !== 'true' ||
    !env.OFFICIAL_DAILY_BATCH_QA_DATABASE_URL ||
    env.SUPABASE_URL !== env.OFFICIAL_DAILY_BATCH_QA_DATABASE_URL
  ) {
    return new Response(null, { status: 404, headers });
  }
  const body = await readDailyResultJsonBody(request, 128);
  const value = body.ok ? body.value : null;
  if (
    value &&
    typeof value === 'object' &&
    Object.keys(value).length === 1 &&
    'ticket' in value &&
    typeof value.ticket === 'string' &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value.ticket)
  ) {
    try {
      await processDailyNotification(
        createServerSupabaseClient(),
        value.ticket,
        env.OFFICIAL_DAILY_EDITOR_ISSUANCE_ENABLED === 'true',
        env.OFFICIAL_DAILY_PRIMARY_SCHEDULING_QA_ENABLED === 'true',
      );
    } catch {
      // Private state remains recoverable after lease expiry. Never return diagnostics to transport.
    }
  }
  return new Response(null, { status: 204, headers });
}
