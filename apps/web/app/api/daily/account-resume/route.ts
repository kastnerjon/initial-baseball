import { NextRequest, NextResponse } from 'next/server';
import { creatorAuthClient, creatorAuthConfiguration, creatorAuthResponse, inspectCreatorAccountSession, sameOriginPost } from '../../../serverCreatorAccountAuth';
import { readDailyResultJsonBody } from '../../../dailyResultRequestBody';
import { ACCOUNT_ID, isAccountResultLineupId, resultRecord } from '../../../accountGameResultsContract';
import { isPrimarySignedCohort } from '../../../primarySignedCohort';
import { getDailyProgressionSecret } from '../../../dailyProgressionSecret';
import { createPrimaryGameRequestCredentials, gameAuthCookieFingerprint } from '../../../primaryGameRequestCredentials';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
import { createPrimaryDailyAccountCheckpointService, primaryDailyAccountCheckpointsEnabled } from '../../../primaryDailyAccountCheckpointService';
import { createSupabasePrimaryDailyAccountCheckpointStore } from '../../../supabasePrimaryDailyAccountCheckpointStore';
import { createServerPrimarySignedRuntime } from '../../../serverCanonicalRuntime';
import { createPrimaryDailyCompletionService } from '../../../primaryDailyCompletionService';
import { createSupabasePrimaryDailyCompletionStore } from '../../../supabasePrimaryDailyCompletionStore';

/** Exact verified owner resume. POST because a terminal checkpoint may need
 * idempotent receipt recovery and a new browser may need its private cookie.
 * The client must hold the same origin-wide credential lock as first admission. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  let finish = (response: NextResponse) => response;
  const respond = (data: unknown, status = 200) => creatorAuthResponse(finish(NextResponse.json(data,{status})));
  if (!primaryDailyAccountCheckpointsEnabled()) return respond({error:'not_found'},404);
  const config = creatorAuthConfiguration(request);
  if (!config) return respond({error:'not_found'},404);
  if (!sameOriginPost(request)) return respond({error:'forbidden'},403);
  if (request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase() !== 'application/json')
    return respond({error:'invalid_request'},400);
  const body = await readDailyResultJsonBody(request,512);
  if (!body.ok || !resultRecord(body.value) || Object.keys(body.value).length !== 1
    || !isAccountResultLineupId(body.value.lineupId) || !body.value.lineupId.startsWith('daily-'))
    return respond({error:'invalid_request'},400);
  const puzzleId = body.value.lineupId, puzzleDate = puzzleId.slice(6,16);
  if (!isPrimarySignedCohort({ puzzleId, puzzleDate, rulesetVersion:'points-v4' }))
    return respond({error:'not_found'},404);
  const expected = request.headers.get('x-expected-account-id');
  if (expected === null || !ACCOUNT_ID.test(expected)) return respond({error:'account_changed'},409);
  try {
    const cookies = request.headers.get('cookie');
    const fingerprint = gameAuthCookieFingerprint(cookies);
    if (fingerprint === null) return respond({error:'authentication_required'},401);
    const auth = creatorAuthClient(request,config);
    finish = auth.finish;
    const session = await inspectCreatorAccountSession(auth.client);
    if (session.kind === 'unavailable') return respond({error:'game_unavailable'},503);
    if (session.kind !== 'verified') return respond({error:'authentication_required'},401);
    if (session.id !== expected) return respond({error:'account_changed'},409);
    const scope = { verifiedAccountId:session.id,puzzleId,purpose:'ranked' as const };
    const secret = getDailyProgressionSecret(), db = createServerSupabaseClient();
    const service = createPrimaryDailyAccountCheckpointService(secret,createSupabasePrimaryDailyAccountCheckpointStore(db));
    const status = await service.status(scope);
    if (!status) return respond({kind:'missing',lineupId:puzzleId});
    if (status.kind === 'terminal') return await recover();
    if (status.kind === 'expired') return respond({kind:'expired',lineupId:puzzleId});
    const credentials = createPrimaryGameRequestCredentials(secret);
    const browser = credentials.browser(cookies,request.url,true);
    const runtime = await createServerPrimarySignedRuntime(puzzleId,puzzleDate,browser.browserDigest,session.id);
    const active = await service.resume(scope,browser.browserDigest,runtime);
    if (active.kind === 'terminal') return await recover(); // final action won while opening
    if (active.kind === 'expired') return respond({kind:'expired',lineupId:puzzleId});
    if (active.kind !== 'active') return respond({error:'game_conflict'},409);
    const response = respond({...active,lineupId:puzzleId});
    if (browser.setCookie) response.headers.append('set-cookie',browser.setCookie);
    response.headers.append('set-cookie',credentials.rememberAccount(session.id,browser.browserDigest,fingerprint,Date.now(),request.url));
    return response;

    async function recover() {
      const saved = await service.readTerminalForCompletion(scope);
      if (!saved) return respond({error:'game_conflict'},409);
      const terminalRuntime = await createServerPrimarySignedRuntime(puzzleId,puzzleDate,saved.browserDigest,scope.verifiedAccountId);
      await createPrimaryDailyCompletionService(terminalRuntime,createSupabasePrimaryDailyCompletionStore(db))
        .submit(saved.progressionToken,scope.verifiedAccountId);
      // Never expose the original browser digest or terminal proof.
      return respond({kind:'completed',lineupId:puzzleId});
    }
  } catch { return respond({error:'game_unavailable'},503); }
}
