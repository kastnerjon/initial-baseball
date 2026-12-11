import { readDailyResultJsonBody } from '../../../../dailyResultRequestBody';
import { processNamedDailyCommand } from '../../../../serverNamedDailyCommand';
import { processDailyNotification } from '../../../../serverDailyBatch';
import { createServerSupabaseClient } from '../../../../serverSupabaseClient';

export async function POST(request: Request): Promise<Response> {
  const headers = { 'Cache-Control': 'private, no-store' };
  const env = process.env;
  // Exact database binding is independent of the QA flags and URLs.
  const productionPrimary = env.VERCEL_ENV === 'production' &&
    env.OFFICIAL_DAILY_PRIMARY_BATCH_PRODUCTION_ENABLED === 'true' &&
    env.SUPABASE_URL === 'https://dwreeiydvwikpamlokji.supabase.co';
  const productionNamed = env.VERCEL_ENV === 'production' &&
    env.OFFICIAL_DAILY_NAMED_BATCH_PRODUCTION_ENABLED === 'true' &&
    env.OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED === 'true' &&
    env.SUPABASE_URL === 'https://dwreeiydvwikpamlokji.supabase.co';
  const qa = env.VERCEL_ENV === 'preview' &&
    env.OFFICIAL_DAILY_BATCH_QA_ENABLED === 'true' &&
    env.OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED === 'true' &&
    env.OFFICIAL_DAILY_BATCH_QA_DATABASE_URL === 'https://iklbnlicgsxxhaoiscor.supabase.co' &&
    env.SUPABASE_URL === env.OFFICIAL_DAILY_BATCH_QA_DATABASE_URL;
  const named = productionNamed || (qa && env.OFFICIAL_DAILY_NAMED_BATCH_QA_ENABLED === 'true');
  if (!productionPrimary && !named && !qa) {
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
      const db = createServerSupabaseClient();
      if (named && await processNamedDailyCommand(db, value.ticket,
        env.OFFICIAL_DAILY_EDITOR_ISSUANCE_ENABLED === 'true').catch(() => false)) {
        return new Response(null, { status: 204, headers });
      }
      if (productionPrimary || qa) await processDailyNotification(
        db,
        value.ticket,
        qa && env.OFFICIAL_DAILY_EDITOR_ISSUANCE_ENABLED === 'true',
        productionPrimary || (qa && env.OFFICIAL_DAILY_PRIMARY_SCHEDULING_QA_ENABLED === 'true'),
        productionPrimary || (qa && env.OFFICIAL_DAILY_PRIMARY_SCHEDULING_QA_ENABLED === 'true' &&
          env.OFFICIAL_DAILY_EDITOR_ISSUANCE_ENABLED !== 'true'),
      );
    } catch {
      // Private state remains recoverable after lease expiry. Never return diagnostics to transport.
    }
  }
  return new Response(null, { status: 204, headers });
}
