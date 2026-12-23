import { NextRequest } from 'next/server';
import { validateIssuedDailyCalendarDate } from '@initial-baseball/daily/official-edition-identity';
import { isOriginalPrimaryPuzzleId } from '../../../../../originalPrimaryReplayIdentity';
import { getPacificDailyDateString } from '../../../../../getPacificDailyDateString';
import { readOriginalPrimaryAttemptSigningKeys } from '../../../../../originalPrimaryAttemptSigningKeys';
import { createOriginalPrimaryAttemptBrowserCredential } from '../../../../../customNineAttemptBrowserCredential';
import { createServerOriginalPrimaryAttemptGame } from '../../../../../serverOriginalPrimaryAttemptGame';
import { creatorAuthConfiguration, creatorAuthClient, inspectCreatorAccountSession } from '../../../../../serverCreatorAccountAuth';
import { originalPrimaryAttemptNewStartsEnabled } from '../../../../../originalPrimaryAttemptAvailability';
import { readOrNameOriginalPrimaryLeaderboard } from '../../../../../serverOriginalPrimaryLeaderboard';
import { parseBody, readBoundedJson, respond } from '../../../../../officialDailyEditionRequest';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ puzzleId: string; action: string }> };
const reply = (body: unknown, status = 200) => {
  const response = respond(body,status);
  response.headers.set('vary','Cookie');
  return response;
};

/** Default-off route. The independent new-start switch can close reservations
 * without stranding existing scorecards or resolution retries. No page uses
 * this transport until the client restore and legacy-outbox gate is complete. */
export async function POST(request: NextRequest, context: Context) {
  if (process.env.ORIGINAL_PRIMARY_ATTEMPT_TRANSPORT_ENABLED !== 'true') return reply({error:'not_found'},404);
  const {puzzleId,action} = await context.params;
  const date = puzzleId.slice(6,16);
  if (!isOriginalPrimaryPuzzleId(date,puzzleId) ||
    !['bootstrap','scorecard','hints','resolve','leaderboard','name'].includes(action)) return reply({error:'not_found'},404);
  try { validateIssuedDailyCalendarDate(date); } catch { return reply({error:'not_found'},404); }
  const url = new URL(request.url);
  if (url.protocol !== 'https:' || request.headers.get('origin') !== url.origin) return reply({error:'forbidden'},403);
  if (url.search || request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json')
    return reply({error:'invalid_request'},400);
  let play: ReturnType<typeof parseBody> | undefined;
  let displayName: unknown;
  try {
    const body = await readBoundedJson(request, 20480);
    if (action === 'bootstrap' || action === 'scorecard' || action === 'leaderboard') {
      if (!body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).join(',') !== 'date' || !('date' in body) || body.date !== date)
        return reply({error:'invalid_request'},400);
    } else if (action === 'name') {
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).sort().join(',') !== 'date,displayName'
        || !('date' in body) || body.date !== date || !('displayName' in body))
        return reply({error:'invalid_request'},400);
      displayName = body.displayName;
    } else {
      play = parseBody(body, action === 'hints' ? 'hints' : 'resolve', 16384);
    }
  } catch { return reply({error:'invalid_request'},400); }

  let finish: (response: ReturnType<typeof reply>) => ReturnType<typeof reply> = response => response;
  try {
    const signing = readOriginalPrimaryAttemptSigningKeys();
    const credential = createOriginalPrimaryAttemptBrowserCredential(signing.active,signing.legacy);
    const cookie = request.headers.get('cookie');
    const identity = credential.inspect(cookie,puzzleId,request.url);
    const canStart = originalPrimaryAttemptNewStartsEnabled(date) && date === getPacificDailyDateString();
    if (identity.kind === 'absent') {
      if (action === 'scorecard') return reply({error:'not_found'},404);
      if (action !== 'bootstrap') return reply({error:'forbidden'},403);
      if (!canStart) return reply({error:'not_found'},404);
      const response = reply({error:'cookie_required'},428);
      response.headers.append('set-cookie',credential.issue(puzzleId,request.url).setCookie);
      return response;
    }
    if (identity.kind !== 'valid') return reply({error:'forbidden'},403);

    let verifiedAccountId: string | null = null;
    // Guest requests do not contact Auth. A present but unavailable session
    // cannot be silently downgraded to a guest during ownership-sensitive play.
    if (/(?:^|;\s*)sb-[A-Za-z0-9_-]+-auth-token(?:\.[0-9]+)?=/.test(cookie ?? '')) {
      const config = creatorAuthConfiguration(request);
      if (!config) throw Error('Auth configuration unavailable.');
      const auth = creatorAuthClient(request,config);
      finish = auth.finish;
      const account = await inspectCreatorAccountSession(auth.client);
      if (account.kind === 'unavailable') throw Error('Auth unavailable.');
      if (account.kind === 'verified') verifiedAccountId = account.id;
    }
    const game = await createServerOriginalPrimaryAttemptGame({ puzzleId,date,
      browserKeyDigest:identity.browserKeyDigest,verifiedAccountId,signing });
    let response: ReturnType<typeof reply>;
    if (action === 'scorecard') {
      const card = await game.readScorecard();
      response = card ? reply(card) : reply({error:'not_found'},404);
    } else if (action === 'bootstrap') {
      const existing = await game.readScorecard();
      if (existing) {
        // Restore via the scorecard, not a new empty client-side game.
        response = reply(existing);
      } else if (!canStart) response = reply({error:'not_found'},404);
      else {
        await game.getBootstrap(date,'points-v4');
        const card = await game.readScorecard();
        if (!card) throw Error('Original Primary scorecard unavailable.');
        response = reply(card);
      }
    } else if (action === 'leaderboard' || action === 'name') {
      const card = await game.readScorecard();
      if (!card) response = reply({error:'not_found'},404);
      else {
        const result = await readOrNameOriginalPrimaryLeaderboard(card,
          action === 'name' ? {kind:'submit',displayName} : {kind:'read'});
        response = result.ok ? reply(result.value) : reply({error:result.error},
          result.error === 'name_conflict' ? 409 : result.error === 'invalid_request' ? 400 : 404);
      }
    } else if (action === 'hints') response = reply(await game.getHintBundle(play!.progressionToken));
    else response = reply(await game.resolveAtBat(play!));
    const out = finish(response);
    if (identity.replacementSetCookie) out.headers.append('set-cookie',identity.replacementSetCookie);
    return out;
  } catch { return finish(reply({error:'unavailable'},503)); }
}
