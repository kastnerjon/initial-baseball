import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  creatorAuthClient, creatorAuthConfiguration, creatorAuthResponse, verifiedCreatorAccount,
} from '../../../serverCreatorAccountAuth';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
import { isCustomLineupV2CompetitiveReadEnabled } from '../../../serverCustomLineupV2CompetitiveRead';
import {
  boundedCreatorRead, isValidCreatorCreationsCursor, isValidCreatorCreationsSearch, listedCreations, listVerifiedCreatorCreations,
} from '../../../serverCreatorCreationsRead';

const fail = (error: string, status: number) =>
  creatorAuthResponse(NextResponse.json({ error }, { status }));

/** Only the server-verified account may page through its private creator metadata. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const config = creatorAuthConfiguration(request);
  const keys = [...request.nextUrl.searchParams.keys()];
  const cursor = request.nextUrl.searchParams.get('cursor');
  const search = request.nextUrl.searchParams.get('q');
  if (!config || keys.some(key => key !== 'cursor' && key !== 'q') || new Set(keys).size !== keys.length
    || (cursor !== null && !isValidCreatorCreationsCursor(cursor))
    || (search !== null && !isValidCreatorCreationsSearch(search))) {
    return fail('not_found', 404);
  }
  const auth = creatorAuthClient(request, config);
  const account = await verifiedCreatorAccount(auth.client);
  if (!account) return auth.finish(fail('authentication_required', 401));
  const expected=request.headers.get('x-expected-account-id');
  if(expected!==null&&expected!==account.id)return auth.finish(fail('account_changed',409));

  try {
    const db = createServerSupabaseClient();
    const page = await listVerifiedCreatorCreations(
      db, account.id, cursor, search,
    );
    // A presentation continuity marker, never an authorization or database selector.
    const accountScope = createHash('sha256')
      .update('initial-baseball:my-creations:v1:' + account.id).digest('hex');
    const ids = page.creations.map(item => item.puzzleId);
    const statsEnabled = ids.length && isCustomLineupV2CompetitiveReadEnabled();
    const [listed, stats] = await Promise.all([
      listedCreations(db, ids),
      statsEnabled ? boundedCreatorRead(signal => db.rpc('custom_creator_summaries_v1', {
        p_owner: account.id, p_ids: ids,
      }).abortSignal(signal)).catch(() => null) : null,
    ]);
    const rows = stats && stats !== 'timeout' && !stats.error && Array.isArray(stats.data) ? stats.data : [];
    const creations = page.creations.map(item => {
      const saved = { ...item, listed: listed?.has(item.puzzleId) };
      const row = rows.find(entry => entry?.id === item.puzzleId);
      if (!row || !Number.isSafeInteger(row.plays) || row.plays < 0 ||
        (row.plays === 0 ? row.average !== null : !Number.isFinite(row.average))) return saved;
      return { ...saved, plays: row.plays, average: row.average };
    });
    return auth.finish(NextResponse.json({ ...page, creations, accountScope }));
  } catch {
    // No DB row contents, account identity, SQL or private clues in error response/logs.
    return auth.finish(fail('creations_unavailable', 503));
  }
}
