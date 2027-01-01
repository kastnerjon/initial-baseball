import 'server-only';
import { checkCreatorPreview, RetiredCustomLineup } from './serverCustomLineupRetirement';
import { compatibleCard } from './playerCardTransport';
import { validateCustomLineupPuzzleId } from '@initial-baseball/daily';
import { decodeCustomNineTerminalReveal } from './customNineGameplayPayloadCodec';
import { hasUnexpectedCustomNinePostBody } from './customNineAttemptRequestBody';
import { readCustomNineJsonBody } from './customNineHintHttp';
import { CustomNineHintRequestError } from './serverCustomNineHints';
import { createServerCustomLineupV2AttemptBootstrap } from './serverCustomLineupV2AttemptBootstrap';
import { createServerCustomLineupV2AttemptHintService } from './serverCustomLineupV2AttemptHints';
import { createServerCustomLineupV2IncorrectGuessService } from './serverCustomLineupV2IncorrectGuesses';
import { createServerCustomLineupV2CompletedAdmissionService } from './serverCustomLineupV2CompletedAdmission';
import { createServerCustomLineupV2CompetitiveRead, isCustomLineupV2CompetitiveReadEnabled } from './serverCustomLineupV2CompetitiveRead';
import { inspectCustomLineupV2AccountCreator } from './serverCustomLineupV2AccountCreatorExclusion';
import { expectedCustomAccountMatches, scopedCustomAttemptsEnabled, selectCustomAttemptCookie } from './serverCustomScopedAttempt';
import { permitsCustomAttemptRead } from './serverCustomAttemptOwnerRead';
import { canonicalCustomAttemptsEnabled, readCanonicalCustomAttempt, readCanonicalCustomResolution,
  type CanonicalCustomResolution, type CustomAttemptAccess } from './serverCanonicalCustomAttempt';
import type { CustomResultAccountScope } from './supabaseCustomLineupV2ReservationRepository';
import { accountActiveGameAdmissionsPaused } from './accountActiveGameAdmissions';

const HEADERS = { 'cache-control': 'private, no-store', 'vary': 'Cookie' } as const;
type Action = 'bootstrap' | 'hint' | 'resolve' | 'submit' | 'comparison';
type Context = { params: Promise<{ puzzleId: string }> };

export function isCustomLineupV2GameplayTransportEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED === 'true';
}
function response(error: string, status: number): Response {
  return Response.json({ error }, { status, headers: HEADERS });
}
function tokenOnly(value: unknown): string | null {
  if (!record(value) || Object.keys(value).length !== 1) return null;
  return typeof value.progressionToken === 'string' && value.progressionToken.length > 0
    && value.progressionToken.length <= 4096 ? value.progressionToken : null;
}
function resolveBody(value: unknown): { progressionToken: string; giveUp: true }
  | { progressionToken: string; submittedPlayerId: string } | null {
  if (!record(value) || Object.keys(value).length !== 2) return null;
  const token = value.progressionToken;
  if (typeof token !== 'string' || !token || token.length > 4096) return null;
  if (value.giveUp === true) return { progressionToken: token, giveUp: true };
  if (typeof value.submittedPlayerId === 'string'
    && /^ibp_[0-9a-f]{20}$/.test(value.submittedPlayerId)) {
    return { progressionToken: token, submittedPlayerId: value.submittedPlayerId };
  }
  return null;
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function serviceError(kind: string): Response {
  const status = kind === 'not_found' ? 404 : kind === 'invalid_credential' ? 403
    : kind === 'invalid_progression' ? 400 : 409;
  return response(kind, status);
}

async function dispatchCustomLineupV2Action(
  request: Request, puzzleId: string, cookie: CustomAttemptAccess,
  action: Action, verifiedOwner: boolean, accountScope: CustomResultAccountScope, canonical?: { bootstrap:true } | { resolution:CanonicalCustomResolution },
): Promise<Response> {
    const scopeOptions = accountScope === undefined ? undefined : { accountScope };
    const localHints = request.headers.get('x-ib-hints') === 'current-v1';
    if (action === 'bootstrap') {
      if (await hasUnexpectedCustomNinePostBody(request)) return response('invalid_request', 400);
      if (typeof cookie==='object' && cookie!==null) return response('invalid_credential',403);
      let result = await createServerCustomLineupV2AttemptBootstrap(canonical && 'bootstrap' in canonical
        ? {...scopeOptions,canonicalAccountAttempt:true,...(accountActiveGameAdmissionsPaused()?{canonicalAdmissionsPaused:true}:{})}:scopeOptions)
        .bootstrap(puzzleId, cookie, request.url, verifiedOwner, localHints);
      let finishBootstrap=(r:Response)=>r;
      if ((result.kind==='ambiguous' || result.kind==='paused') && typeof accountScope==='string') {
        const paused=result.kind==='paused';
        const selected=await selectCustomAttemptCookie(request,puzzleId,accountScope,true);
        if (selected.kind==='invalid' || !await permitsCustomAttemptRead(puzzleId,selected.cookie,accountScope,true))
          return paused ? response('account_admissions_paused',503) : response('account_attempt_conflict',409);
        // Preserve an explicitly credentialed historical device attempt, but
        // never create a third row or choose a winner for a fresh device.
        result=await createServerCustomLineupV2AttemptBootstrap(scopeOptions)
          .bootstrap(puzzleId,selected.cookie,request.url,false,localHints);
        finishBootstrap=selected.finish;
      }
      switch (result.kind) {
        case 'not_found':
        case 'conflict':
        case 'invalid_credential': return serviceError(result.kind);
        case 'ambiguous': return response('account_attempt_conflict',409);
        case 'paused': return response('account_admissions_paused',503);
        case 'preview':
          await checkCreatorPreview(puzzleId);
          return Response.json({
            ...result.bootstrap, attemptMode: 'creator_preview',
          }, { headers: HEADERS });
        case 'ready': {
          const r = Response.json({
            ...result.bootstrap, attemptMode: 'reserved',
            attemptProgress: result.attemptProgress,
            ...(localHints && result.resolvedAnswers ? { resolvedAnswers: result.resolvedAnswers } : {}),
          }, { headers: HEADERS });
          if (result.setCookie !== null) r.headers.set('set-cookie', result.setCookie);
          return finishBootstrap(r);
        }
        case 'completed': return finishBootstrap(Response.json({
          attemptMode: 'completed', atBats: result.atBats,
          strikeLimit: result.strikeLimit, completedAtBats: result.completedAtBats,
          revision: result.revision, completedAt: result.completedAt,
          ...(localHints && result.resolvedAnswers ? { resolvedAnswers: result.resolvedAnswers } : {}),
        }, { headers: HEADERS }));
      }
    }
    if (action === 'comparison') {
      if (await hasUnexpectedCustomNinePostBody(request)) return response('invalid_request',400);
      if (accountScope !== undefined && !await permitsCustomAttemptRead(puzzleId,cookie,accountScope)) return response('invalid_credential',403);
      const comparison = typeof cookie==='object' && cookie!==null
        ? createServerCustomLineupV2CompetitiveRead({accountScope:accountScope??null}) : createServerCustomLineupV2CompetitiveRead();
      const result = request.headers.get('x-ib-comparison') === 'active-v1'
        ? await comparison.readActive(puzzleId, cookie)
        : await comparison.read(puzzleId, cookie);
      if (result.kind==='disabled') return response('not_found',404);
      if (result.kind!=='ready') return serviceError(result.kind);
      return Response.json(result.snapshot,{headers:HEADERS});
    }
    if (action === 'submit') {
      if (await hasUnexpectedCustomNinePostBody(request)) return response('invalid_request', 400);
      const service = scopeOptions === undefined ? createServerCustomLineupV2CompletedAdmissionService()
        : createServerCustomLineupV2CompletedAdmissionService(scopeOptions);
      const result = await service.admit(puzzleId, cookie);
      if (result.kind !== 'admitted') return serviceError(result.kind);
      return Response.json({ status: result.status,
        ...(result.populationAdmitted === undefined ? {} : { populationAdmitted: result.populationAdmitted }),
      }, {
        status: result.status === 'created' ? 201 : 200, headers: HEADERS,
      });
    }
    // Hint and resolve are JSON-only mutations. Check media type before reading a stream.
    if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
      !== 'application/json') return response('invalid_request', 400);
    const body: unknown = await readCustomNineJsonBody(request);
    if (action === 'hint') {
      const token = tokenOnly(body);
      if (token === null) return response('invalid_request', 400);
      const result = await createServerCustomLineupV2AttemptHintService(scopeOptions)
        .reveal(puzzleId, cookie, token);
      if (result.kind !== 'revealed') return serviceError(result.kind);
      return Response.json({
        hint: result.hint, revision: result.revision,
        progressionToken: result.progressionToken,
      }, { headers: HEADERS });
    }
    const guess = resolveBody(body);
    if (guess === null) return response('invalid_request', 400);
    const result = await createServerCustomLineupV2IncorrectGuessService(
      canonical && 'resolution' in canonical ? { ...scopeOptions, resolution:canonical.resolution } : scopeOptions)
      .attempt(puzzleId, cookie, guess, localHints);
    if (result.kind !== 'incorrect' && result.kind !== 'terminal') {
      return serviceError(result.kind);
    }
    if (result.kind === 'incorrect') return Response.json({
      kind: 'incorrect', ...(localHints ? { hintBundle: result.hintBundle } : {}),
      strikeCount: result.strikeCount, revision: result.revision,
      progressionToken: result.progressionToken,
    }, { headers: HEADERS });
    return Response.json({
      kind: 'terminal', result: result.result,
      reveal: compatibleCard(decodeCustomNineTerminalReveal(result.reveal), request),
      progressionToken: result.progressionToken, revision: result.revision,
      completed: result.completed, hintBundle: result.hintBundle,
    }, { headers: HEADERS });

}

/** Disabled by default. A private transport boundary for the already reviewed
 * v2 ledger services; no route may dispatch terminal vs nonterminal guesses
 * separately. Public activation requires its own security/release decision.
 */
export async function handleCustomLineupV2GameplayPost(
  request: Request, context: Context, action: Action,
): Promise<Response> {
  // Gate all actions before inspecting a body, cookie or contacting persistence.
  if (!isCustomLineupV2GameplayTransportEnabled()
    || (action==='comparison' && !isCustomLineupV2CompetitiveReadEnabled())) return response('not_found',404);
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return response('forbidden', 403);
  }
  if (new URL(request.url).search !== '') return response('invalid_request', 400);
  let finish: (result: Response) => Response = result => result;
  try {
    const { puzzleId } = await context.params;
    try { validateCustomLineupPuzzleId(puzzleId); }
    catch { return response('not_found', 404); }
    const cookie = request.headers.get('cookie');
    const access = await inspectCustomLineupV2AccountCreator(
      request, puzzleId, cookie, nextFinish => { finish = nextFinish; },
    );
    finish = access.finish;
    if (access.owner && action !== 'bootstrap') {
      return finish(response('invalid_credential', 403));
    }
    const scope = process.env.CUSTOM_RESULT_ACCOUNT_LINKS_ENABLED === 'true' ? access.accountId ?? null : undefined;
    if (scopedCustomAttemptsEnabled()) {
      if (scope === undefined) return finish(response('session_unavailable', 503));
      if (!expectedCustomAccountMatches(request, scope)) return finish(response('account_changed', 409));
      if (!access.owner) {
        if (typeof scope==='string' && canonicalCustomAttemptsEnabled()) {
          if (action==='bootstrap') return finish(await dispatchCustomLineupV2Action(request,puzzleId,cookie,action,false,scope,{bootstrap:true}));
          if (action==='resolve') {
            const resolution=await readCanonicalCustomResolution(scope,puzzleId,cookie);
            if (resolution) return finish(await dispatchCustomLineupV2Action(
              request,puzzleId,resolution.access,action,false,scope,{resolution}));
          } else {
            const canonical=await readCanonicalCustomAttempt(scope,puzzleId,cookie);
            if (canonical) return finish(await dispatchCustomLineupV2Action(request,puzzleId,canonical,action,false,scope));
          }
        }
        const selected = await selectCustomAttemptCookie(request, puzzleId, scope, action === 'bootstrap');
        if (selected.kind === 'invalid') return finish(response('invalid_credential', 403));
        if (typeof scope==='string' && canonicalCustomAttemptsEnabled()
          && !await permitsCustomAttemptRead(puzzleId,selected.cookie,scope,true)) return finish(response('invalid_credential',403));
        return finish(selected.finish(await dispatchCustomLineupV2Action(
          request, puzzleId, selected.cookie, action, false, scope,
        )));
      }
    }
    return finish(await dispatchCustomLineupV2Action(request, puzzleId, cookie, action, access.owner, scope));
  } catch (error) {
    if (action === 'bootstrap' && error instanceof RetiredCustomLineup) {
      return finish(response('lineup_retired', 410));
    }
    if (error instanceof CustomNineHintRequestError) {
      return finish(response('invalid_request', 400));
    }
    // Action/status only: never log the exception, request, credentials, or clues.
    console.error(JSON.stringify({
      event: 'custom_lineup_gameplay_unavailable', action, status: 503,
    }));
    return finish(response('session_unavailable', 503));
  }
}
