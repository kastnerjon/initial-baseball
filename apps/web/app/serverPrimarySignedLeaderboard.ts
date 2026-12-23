import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { parseCompletionDisplayName } from '@initial-baseball/shared';
import { automaticDailyLeaderboardCutover } from './dailyAnonymousLeaderboardPolicy';
import { readIdentity, formatLeaderboard, type LeaderboardIdentity } from './dailyNineLeaderboardService';
import { decodeLeaderboardRows } from './supabaseDailyNineLeaderboardRepository';
import { isPrimarySignedCohort } from './primarySignedCohort';
import { createPrimaryGameRequestCredentials, gameAuthCookieFingerprint } from './primaryGameRequestCredentials';
import { getDailyProgressionSecret } from './dailyProgressionSecret';
import { creatorAuthClient, creatorAuthConfiguration, inspectCreatorAccountSession } from './serverCreatorAccountAuth';
import { createServerSupabaseClient } from './serverSupabaseClient';

type Scope = { accountId: string | null; browserDigest: string | null };
const fail = () => new Error('Signed leaderboard unavailable.');
const idPattern = /^primary-signed-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function createPrimarySignedLeaderboard(db: ReturnType<typeof createServerSupabaseClient>) {
  async function read(identity: LeaderboardIdentity, scope: Scope, cutoff: string) {
    const { data, error } = await db.rpc('daily_nine_primary_signed_leaderboard', {
      p_puzzle_id: identity.puzzleId, p_puzzle_date: identity.puzzleDate,
      p_puzzle_number: identity.puzzleNumber, p_ruleset_version: identity.rulesetVersion,
      p_account_id: scope.accountId, p_browser_digest: scope.accountId === null ? scope.browserDigest : null,
      p_automatic_cutover: cutoff,
    });
    if (error) throw fail();
    const rows = decodeLeaderboardRows(data, true);
    if (rows.filter(row => row.isOwnEntry).length > 1
      || (scope.accountId === null && scope.browserDigest === null && rows.some(row => row.isOwnEntry))) throw fail();
    return formatLeaderboard(rows, true);
  }
  return {
    read,
    async name(identity: LeaderboardIdentity, scope: Scope, cutoff: string, displayName: string) {
      if (scope.accountId !== null || scope.browserDigest === null) return { status: 'not_eligible' as const };
      const view = await read(identity, scope, cutoff);
      if (!view.ownEntry) return { status: 'not_eligible' as const };
      // Exact eligible guest winner, scoped by a verified browser credential.
      // Neither an arbitrary submission ID nor an account UUID comes from the client.
      const { data, error } = await db.from('primary_daily_signed_completions').select('submission_id')
        .eq('puzzle_id', identity.puzzleId).eq('puzzle_date', identity.puzzleDate)
        .eq('ruleset_version', identity.rulesetVersion).eq('browser_digest', scope.browserDigest)
        .eq('eligible', true).eq('purpose', 'ranked').eq('account_bound', false).maybeSingle();
      if (error) throw fail();
      if (data === null || typeof data.submission_id !== 'string' || !idPattern.test(data.submission_id)) {
        return { status: 'not_eligible' as const };
      }
      const result = await db.rpc('name_primary_daily_signed_guest', {
        p_submission_id: data.submission_id, p_browser_digest: scope.browserDigest, p_display_name: displayName,
      });
      if (result.error) throw fail();
      if (result.data === 'not_eligible') return { status: 'not_eligible' as const };
      if (result.data === 'conflict') return { status: 'conflict' as const };
      if (result.data !== 'created' && result.data !== 'existing') throw fail();
      return { status: 'ok' as const, view: await read(identity, scope, cutoff) };
    },
  };
}

/** Public read and optional own rank use one exact signed cohort.
 * Personal scope is derived only from freshly verified Auth or the existing
 * signed browser cookie; no browser credential is issued by a read.
 */
export async function handlePrimarySignedLeaderboard(
  request: Request, input: unknown, action: 'public' | 'own' | 'name',
): Promise<NextResponse> {
  let finish = (response: NextResponse) => response;
  const respond = (value: unknown, status = 200) => {
    const response = finish(NextResponse.json(value, { status }));
    response.headers.set('cache-control', 'private, no-store');
    return response;
  };
  try {
    const identity = readIdentity(input);
    if (!identity || !isPrimarySignedCohort(identity)) return respond({ error: 'not_eligible' }, 404);
    const origin = request.headers.get('origin');
    const url = new URL(request.url);
    if ((origin !== null && origin !== url.origin) || (action === 'name' && (origin !== url.origin || url.search !== ''
      || request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json'))) {
      return respond({ error: 'forbidden' }, 403);
    }
    // Read rollback never falls back to bearer-by-ID or legacy ranking.
    const cutoff = automaticDailyLeaderboardCutover(identity.puzzleDate);
    if (!cutoff) return respond({ error: 'leaderboard_unavailable' }, 503);
    const scope: Scope = { accountId: null, browserDigest: null };
    if (action !== 'public') {
      const cookies = request.headers.get('cookie');
      if (gameAuthCookieFingerprint(cookies) !== null) {
        const authRequest = new NextRequest(request.url, { headers: request.headers });
        const config = creatorAuthConfiguration(authRequest);
        if (!config) throw fail();
        const auth = creatorAuthClient(authRequest, config);
        finish = auth.finish;
        const observed = await inspectCreatorAccountSession(auth.client);
        if (observed.kind === 'unavailable') throw fail();
        if (observed.kind === 'verified') scope.accountId = observed.id;
      }
      // A stale tab must not read another account's own rank or name a guest
      // result after sign-out. Fresh verified Auth remains the sole authority.
      if (request.headers.get('x-expected-account-id') !== (scope.accountId ?? 'guest')) {
        return respond({ error: 'account_changed' }, 409);
      }
      if (scope.accountId === null) {
        try { scope.browserDigest = createPrimaryGameRequestCredentials(getDailyProgressionSecret())
          .browser(cookies, request.url, false).browserDigest; }
        catch { /* Missing or invalid credentials never grant personal scope. */ }
      }
    }
    const leaderboard = createPrimarySignedLeaderboard(createServerSupabaseClient());
    if (action !== 'name') return respond(await leaderboard.read(identity, scope, cutoff));
    if (!input || typeof input !== 'object' || Object.keys(input).sort().join(',') !==
      'action,displayName,puzzleDate,puzzleId,puzzleNumber,rulesetVersion' || !('displayName' in input)) {
      return respond({ error: 'invalid_request' }, 400);
    }
    const name = parseCompletionDisplayName(input.displayName);
    if (!name.ok) return respond({ error: 'invalid_request' }, 400);
    const result = await leaderboard.name(identity, scope, cutoff, name.displayName);
    return result.status === 'ok' ? respond(result.view)
      : respond({ error: result.status === 'conflict' ? 'name_conflict' : 'not_eligible' },
        result.status === 'conflict' ? 409 : 404);
  } catch { return respond({ error: 'leaderboard_unavailable' }, 503); }
}
