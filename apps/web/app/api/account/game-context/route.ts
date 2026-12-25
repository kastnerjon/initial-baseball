import { createHmac } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { creatorAuthClient, creatorAuthConfiguration, creatorAuthResponse, inspectCreatorAccountSession } from '../../../serverCreatorAccountAuth';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
import { getDailyProgressionSecret } from '../../../dailyProgressionSecret';
import { gameAuthCookieFingerprint } from '../../../primaryGameRequestCredentials';
import { isPrimarySignedCohort } from '../../../primarySignedCohort';
import { isAccountResultLineupId, GUEST_LINEUP_CONTEXT } from '../../../accountGameResultsContract';
import { readAccountCompletedDetails } from '../../../serverAccountCompletedLineup';
import { readVerifiedAccountLineupResult } from '../../../serverAccountGameResults';
import { createPrimaryDailyAccountCheckpointService, primaryDailyAccountCheckpointsEnabled } from '../../../primaryDailyAccountCheckpointService';
import { createSupabasePrimaryDailyAccountCheckpointStore } from '../../../supabasePrimaryDailyAccountCheckpointStore';
import { canonicalCustomAttemptsEnabled, readCanonicalCustomAttempt } from '../../../serverCanonicalCustomAttempt';

const respond = (value: unknown, status = 200) => creatorAuthResponse(NextResponse.json(value, { status }));

/** One exact verified owner read when opening a lineup on another device.
 * No client-selected owner or browser credential. Names only after an exact
 * verified terminal result; active and guest openings never receive answers.
 * Initial guest pages can skip this request entirely.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  if (process.env.ACCOUNT_GAME_RESULTS_ENABLED !== 'true') return respond({ error: 'not_found' }, 404);
  const query = request.nextUrl.searchParams;
  const lineupId = query.get('lineupId');
  if ([...query.keys()].length !== 1 || !isAccountResultLineupId(lineupId)) return respond({ error: 'invalid_request' }, 400);
  const origin = request.headers.get('origin');
  if (origin !== null && origin !== request.nextUrl.origin) return respond({ error: 'forbidden' }, 403);
  let finish = (response: NextResponse) => response;
  try {
    if (lineupId.startsWith('daily-')) {
      if (!isPrimarySignedCohort({ puzzleId: lineupId, puzzleDate: lineupId.slice(6,16), rulesetVersion: 'points-v4' })) {
        return respond({ error: 'not_found' }, 404);
      }
    } else if (process.env.CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED !== 'true') {
      return respond({ error: 'not_found' }, 404);
    }
    // No Auth/network/DB work for a cookieless guest. Invalid/duplicate cookie
    // material is not silently downgraded to guest.
    if (gameAuthCookieFingerprint(request.headers.get('cookie')) === null) return respond(GUEST_LINEUP_CONTEXT);
    const config = creatorAuthConfiguration(request);
    if (!config) return respond({ error: 'not_found' }, 404);
    const auth = creatorAuthClient(request, config);
    finish = auth.finish;
    const observed = await inspectCreatorAccountSession(auth.client);
    if (observed.kind === 'unavailable') throw new Error('Unavailable');
    if (observed.kind === 'guest') return finish(respond(GUEST_LINEUP_CONTEXT));
    const db = createServerSupabaseClient();
    const result = await readVerifiedAccountLineupResult(db, observed.id, lineupId);
    const completedDetails = result === null ? undefined : await readAccountCompletedDetails(db, observed.id, result);
    const primaryContinuityEnabled = lineupId.startsWith('daily-') && primaryDailyAccountCheckpointsEnabled();
    const primaryCheckpoint = result === null && primaryContinuityEnabled
      ? await createPrimaryDailyAccountCheckpointService(getDailyProgressionSecret(),createSupabasePrimaryDailyAccountCheckpointStore(db))
        .status({ verifiedAccountId:observed.id,puzzleId:lineupId,purpose:'ranked' })
      : null;
    const custom = result === null && lineupId.startsWith('custom-lineup-v2-') && canonicalCustomAttemptsEnabled()
      ? await readCanonicalCustomAttempt(observed.id,lineupId,null,db) : null;
    const customCheckpoint = custom === null ? null : {attemptId:custom.attemptId,revision:custom.revision};
    const saveScope = createHmac('sha256', getDailyProgressionSecret())
      .update(JSON.stringify(['initial-baseball:account-local-save:v1', config.origin, observed.id])).digest('hex');
    return finish(respond({ accountId: observed.id, saveScope, result, ...(completedDetails === undefined ? {} : { completedDetails }), ...(primaryContinuityEnabled ? {primaryContinuityEnabled:true} : {}), ...(primaryCheckpoint === null ? {} : { primaryCheckpoint }), ...(customCheckpoint === null ? {} : {customCheckpoint}) }));
  } catch { return finish(respond({ error: 'results_unavailable' }, 503)); }
}
