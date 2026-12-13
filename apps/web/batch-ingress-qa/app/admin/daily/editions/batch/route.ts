import { POST as processBatch } from '../../../../../../app/admin/daily/editions/batch/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// This application is the only candidate for a host-wide Preview exception.
// Bind its authority to the existing isolated QA project even if both shared
// URL variables are accidentally pointed at the same non-QA database.
const QA_URL = 'https://iklbnlicgsxxhaoiscor.supabase.co';

export async function POST(request: Request): Promise<Response> {
  if (process.env.SUPABASE_URL !== QA_URL ||
      process.env.OFFICIAL_DAILY_BATCH_QA_DATABASE_URL !== QA_URL ||
      !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  }
  return processBatch(request);
}
