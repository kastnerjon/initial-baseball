import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import type { DailyResolutionRequest } from './dailyRuntimeContracts';
import { DailyRuntimeRequestError } from './dailyRuntimeService';
import { createDailyProgressionTokenCodec } from './dailyProgressionToken';
import { getDailyProgressionSecret } from './dailyProgressionSecret';
import { createPrimaryDailyProofCodec } from './primaryDailyAttemptProof';
import { createPrimaryGameRequestCredentials, gameAuthCookieFingerprint } from './primaryGameRequestCredentials';
import { creatorAuthClient, creatorAuthConfiguration, inspectCreatorAccountSession } from './serverCreatorAccountAuth';
import { createServerPrimarySignedRuntime } from './serverCanonicalRuntime';
import { createPrimaryDailyCompletionService } from './primaryDailyCompletionService';
import { createSupabasePrimaryDailyCompletionStore } from './supabasePrimaryDailyCompletionStore';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { automaticDailyLeaderboardCutover } from './dailyAnonymousLeaderboardPolicy';
import { ACCOUNT_ID } from './accountGameResultsContract';
import { isPrimarySignedCohort, primarySignedCutover } from './primarySignedCohort';
import { createPrimaryDailyAccountCheckpointService, primaryDailyAccountCheckpointsEnabled, type PrimaryAccountScope } from './primaryDailyAccountCheckpointService';
import { createSupabasePrimaryDailyAccountCheckpointStore, readQADailyGuessContext } from './supabasePrimaryDailyAccountCheckpointStore';
import { accountActiveGameAdmissionsPaused } from './accountActiveGameAdmissions';

type Action = 'resolve' | 'hints' | 'hint' | 'complete';
type DailyPhase = 'auth_fresh' | 'puzzle' | 'checkpoint_read' | 'combined_read' | 'resolve' | 'checkpoint_write';

function createQADailyTiming(request: Request, action: Action) {
  // Emit fixed phase names and durations only, on the protected QA alias.
  if (action !== 'resolve' || process.env.VERCEL_ENV !== 'preview'
    || process.env.VERCEL_GIT_COMMIT_REF !== 'qa/official-daily-bd26d456'
    || new URL(request.url).origin !== 'https://initial-baseball-web-git-qa-officia-2a5bf9-kastnerjons-projects.vercel.app') return null;
  const started = performance.now();
  const phases: Partial<Record<DailyPhase, number>> = {};
  let auth: 'cached' | 'fresh' = 'cached';
  return {
    async measure<T>(phase: DailyPhase, run: () => Promise<T>): Promise<T> {
      const begin = performance.now();
      try {
        return await run();
      } finally {
        phases[phase] = Math.round(performance.now() - begin);
        if (phase === 'auth_fresh') auth = 'fresh';
      }
    },
    report(actionStage: 'first' | 'later') {
      console.info(JSON.stringify({ kind: 'qa-daily-guess-timing', actionStage, auth,
        phases, totalMs: Math.round(performance.now() - started) }));
    },
  };
}
const PREFIX = 'primary-daily-signed-attempt-v1.';
const unavailable = () => new Error('Game verification unavailable.');
const invalid = () => new DailyRuntimeRequestError('Invalid signed game request.');

/** Legacy requests remain unchanged when disabled. A signed proof never falls
 * back to the legacy runtime, even if configuration is removed. */
export async function handlePrimarySignedGameRequest(
  request: Request, action: Action, input: DailyResolutionRequest,
): Promise<NextResponse | null> {
  const signed = input.progressionToken.startsWith(PREFIX);
  const cutoff = primarySignedCutover();
  const marked = request.headers.get('x-ib-game-protocol') === 'signed-v1';
  if (!signed && !marked && action !== 'complete' && cutoff === null) return null;
  const timing = createQADailyTiming(request, action);
  let finish = (response: NextResponse) => response;
  const response = (data: unknown, status = 200) => {
    const result = finish(NextResponse.json(data, { status }));
    result.headers.set('cache-control', 'private, no-store');
    return result;
  };
  try {
    const secret = getDailyProgressionSecret();
    const proofs = createPrimaryDailyProofCodec(secret);
    const proof = signed ? proofs.verify(input.progressionToken) : null;
    const claims = proof ?? createDailyProgressionTokenCodec(secret).verify(input.progressionToken);
    const protectedCohort = isPrimarySignedCohort(claims, cutoff);
    if (!protectedCohort) {
      if (signed || marked || action === 'complete') return response({ error: 'game_unavailable' }, 409);
      return null;
    }
    // Unbound initial hints are existing local checkpoints, not admission.
    // Advanced legacy state may not continue into the protected cohort.
    if (!signed && action !== 'resolve') {
      if (action === 'complete') throw invalid();
      const initial = createDailyProgressionTokenCodec(secret).verify(input.progressionToken);
      if (initial.pitchNumber !== 1 || initial.strikeCount !== 0 || initial.outCount !== 0 || initial.completed) throw invalid();
      return null;
    }
    // Pre-cutover clients must reload rather than receive a signed token they cannot persist.
    if (action === 'resolve' && !marked) return response({ error: 'reload_required' }, 409);
    const url = new URL(request.url);
    if (request.headers.get('origin') !== url.origin || url.search !== ''
      || request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
      return response({ error: 'forbidden' }, 403);
    }
    // A leaderboard read rollback must not suspend otherwise valid gameplay.
    if (automaticDailyLeaderboardCutover(claims.puzzleDate, {
      ...process.env, DAILY_ANONYMOUS_LEADERBOARD_READ_ROLLBACK: 'false',
    }) === null) throw unavailable();
    if (!signed) {
      const initial = createDailyProgressionTokenCodec(secret).verify(input.progressionToken);
      if (initial.pitchNumber !== 1 || initial.strikeCount !== 0 || initial.outCount !== 0 || initial.completed) throw invalid();
    }
    const cookies = request.headers.get('cookie');
    const credentials = createPrimaryGameRequestCredentials(secret);
    const browser = credentials.browser(cookies, request.url, !signed);
    if (proof !== null) proofs.verifyProgression(input.progressionToken, browser.browserDigest);
    const fingerprint = gameAuthCookieFingerprint(cookies);
    let accountId: string | null = null;
    let sessionCookie: string | null = null;
    // Guests stay guests after login, even at terminal sync. Signed account
    // attempts require original verified owner, not a body/header assertion.
    if (proof?.owner.kind !== 'guest' && fingerprint !== null) {
      const authRequest = new NextRequest(request.url, { headers: request.headers });
      const config = creatorAuthConfiguration(authRequest);
      if (!config) throw unavailable();
      if (signed && action !== 'complete') {
        accountId = credentials.cachedAccount(cookies, browser.browserDigest, fingerprint, Date.now());
      }
      if (accountId === null) {
        const auth = creatorAuthClient(authRequest, config);
        finish = auth.finish;
        const inspectSession = () => inspectCreatorAccountSession(auth.client);
        const session = await (timing ? timing.measure('auth_fresh', inspectSession) : inspectSession());
        if (session.kind === 'unavailable') throw unavailable();
        if (session.kind === 'verified') {
          accountId = session.id;
          // If Auth refreshed the underlying cookies, the next request will
          // miss this fingerprint and verify again. Never trust changed material.
          sessionCookie = credentials.rememberAccount(accountId, browser.browserDigest, fingerprint, Date.now(), request.url);
        }
      }
    }
    if (proof?.owner.kind === 'account' && accountId === null) {
      return response({ error: 'account_changed' }, 409);
    }
    if (proof !== null) {
      try { proofs.verifyProgression(input.progressionToken, browser.browserDigest, accountId); }
      catch { return response({ error: 'account_changed' }, 409); }
    }
    // The verified account must agree with the client display partition.
    // This header is only a stale-view fence, never an owner selector.
    if (action === 'resolve') {
      const expected = request.headers.get('x-expected-account-id');
      if (expected !== 'guest' && (expected === null || !ACCOUNT_ID.test(expected))) {
        return response({ error: 'reload_required' }, 409);
      }
      if (expected !== (accountId ?? 'guest') || (proof?.owner.kind === 'guest' && fingerprint !== null)) {
        return response({ error: 'account_changed' }, 409);
      }
    }
    const loadRuntime = (publication?: () => Promise<unknown>) =>
      createServerPrimarySignedRuntime(claims.puzzleId, claims.puzzleDate, browser.browserDigest, accountId, publication);
    let result: unknown;
    if (action === 'complete') {
      const service = createPrimaryDailyCompletionService(await loadRuntime(),
        createSupabasePrimaryDailyCompletionStore(createServerSupabaseClient()));
      result = await service.submit(input.progressionToken, accountId);
    } else if (action === 'resolve') {
      if (accountId !== null && (proof?.checkpointed === true || primaryDailyAccountCheckpointsEnabled())) {
        // A marked token never silently falls back, even if new admissions
        // are disabled. Existing canonical rows and the receipt guard survive rollback.
        const scope: PrimaryAccountScope = { verifiedAccountId: accountId,
          puzzleId: claims.puzzleId, purpose: proof?.purpose ?? 'ranked' };
        const client = createServerSupabaseClient();
        const store = createSupabasePrimaryDailyAccountCheckpointStore(client);
        // Keep the experiment inside the protected QA branch and origin gate.
        const context = timing && process.env.QA_COMBINE_DAILY_GUESS_READS === 'true'
          ? timing.measure('combined_read', () => readQADailyGuessContext(client, scope)) : null;
        const checkpoints = createPrimaryDailyAccountCheckpointService(secret, timing ? {
          read: scopeToRead => context && scopeToRead === scope ? context.then(value => value.checkpoint)
            : timing.measure('checkpoint_read', () => store.read(scopeToRead)),
          advance: write => timing.measure('checkpoint_write', () => store.advance(write)),
        } : store);
        const runtime = timing ? timing.measure('puzzle', () => loadRuntime(context ? () => context.then(value => value.publication) : undefined)).then(ready => ({
          ...ready,
          resolveAtBat: (input: DailyResolutionRequest) => timing.measure('resolve', () => ready.resolveAtBat(input)),
          admitAndResolve: (...args: Parameters<typeof ready.admitAndResolve>) =>
            timing.measure('resolve', () => ready.admitAndResolve(...args)),
        })) : loadRuntime();
        const resolved = await checkpoints.resolve(scope, browser.browserDigest, input, runtime,
          accountActiveGameAdmissionsPaused());
        if (resolved.kind === 'expired') return response({ error: 'game_expired' }, 410);
        if (resolved.kind === 'paused') return response({ error: 'account_admissions_paused' }, 503);
        if (resolved.kind === 'committed') {
          timing?.report(proof === null ? 'first' : 'later');
          result = resolved.result;
        } else if (resolved.kind === 'legacy' && proof?.checkpointed !== true) result = await (await runtime).resolveAtBat(input);
        else return response({ error: 'game_conflict' }, 409);
      } else {
        const runtime = await loadRuntime();
        result = signed ? await runtime.resolveAtBat(input)
          : await runtime.admitAndResolve(input, { purpose: 'ranked', verifiedAccountId: accountId });
      }
    } else {
      const bundle = await (await loadRuntime()).getHintBundle(input.progressionToken);
      if (action === 'hints') result = bundle;
      else {
        const { hintBundle } = bundle;
        const hint = hintBundle.hints[hintBundle.revealedCount];
        const checkpoint = hintBundle.checkpoints.find(x => x.revealedCount === hintBundle.revealedCount + 1);
        if (!hint || !checkpoint) throw invalid();
        result = { hint: { hintType: hint.hintType, hintLabel: hint.hintLabel, hintValue: hint.hintValue },
          progressionToken: checkpoint.progressionToken };
      }
    }
    const out = response(result);
    // Auth's SSR finish can rewrite Set-Cookie. Append gameplay cookies after it.
    if (browser.setCookie) out.headers.append('set-cookie', browser.setCookie);
    if (sessionCookie) out.headers.append('set-cookie', sessionCookie);
    return out;
  } catch (error) {
    // Never expose Auth/DB/signature details or silently downgrade a bound game.
    return response({ error: error instanceof DailyRuntimeRequestError ? 'invalid_request' : 'game_unavailable' },
      error instanceof DailyRuntimeRequestError ? 400 : 503);
  }
}
