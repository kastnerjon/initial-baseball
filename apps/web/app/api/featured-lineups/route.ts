import { readFeaturedLineups } from '../../serverFeaturedLineups';

export const dynamic = 'force-dynamic';

/** No caller-supplied lookup IDs, identity, or write behavior. */
export async function GET(request: Request): Promise<Response> {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    if (new URL(request.url).search) return Response.json({ tiles: [] }, { status: 400, headers });
    return Response.json({ tiles: await readFeaturedLineups({ signal: request.signal }) }, { headers });
  } catch {
    return Response.json({ tiles: [] }, { status: 503, headers });
  }
}
