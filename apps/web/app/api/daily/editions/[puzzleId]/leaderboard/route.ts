import { validateIssuedDailyCalendarDate } from '@initial-baseball/daily/official-edition-identity';
import { createOfficialDailyAttemptBrowserCredential, isOfficialDailyBrowserPuzzleId } from '../../../../../customNineAttemptBrowserCredential';
import { readOfficialDailyCompetitiveSigningKeys } from '../../../../../officialDailyCompetitiveSigningKeys';
import { isOfficialDailyEditionCompetitiveForPuzzle } from '../../../../../serverOfficialDailyEditionChoice';
import { getPacificDailyDateString } from '../../../../../getPacificDailyDateString';
import { readDailyResultJsonBody } from '../../../../../dailyResultRequestBody';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ puzzleId: string }> };
const HEADERS = { 'cache-control': 'private, no-store' } as const;

function respond(value: unknown, status = 200) {
  return Response.json(value, { status, headers: HEADERS });
}
function notFound() { return respond({ error: 'not_eligible' }, 404); }
function invalid() { return respond({ error: 'invalid_request' }, 400); }

export async function GET(request: Request, context: Context) {
  return handle(request, context, false);
}
export async function POST(request: Request, context: Context) {
  return handle(request, context, true);
}

async function handle(request: Request, context: Context, submit: boolean) {
  const { puzzleId } = await context.params;
  if (!isOfficialDailyEditionCompetitiveForPuzzle(puzzleId)) return notFound();
  if (!isOfficialDailyBrowserPuzzleId(puzzleId)) return notFound();
  const url = new URL(request.url);
  if (url.protocol !== 'https:' || (submit && request.headers.get('origin') !== url.origin)) {
    return respond({ error: 'forbidden' }, 403);
  }
  let date: unknown;
  let ruleset: unknown;
  let displayName: unknown;
  if (submit) {
    if (url.search || request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return invalid();
    }
    const body = await readDailyResultJsonBody(request, 2 * 1024);
    if (!body.ok) return respond({ error: 'invalid_request' }, body.error === 'payload_too_large' ? 413 : 400);
    if (body.value === null || typeof body.value !== 'object' || Array.isArray(body.value)
      || Object.keys(body.value).sort().join(',') !== 'date,displayName,ruleset') return invalid();
    const payload = body.value as Record<string, unknown>;
    ({ date, ruleset, displayName } = payload);
  } else {
    if ([...url.searchParams.keys()].sort().join(',') !== 'date,ruleset') return invalid();
    date = url.searchParams.get('date');
    ruleset = url.searchParams.get('ruleset');
  }
  if (typeof date !== 'string' || ruleset !== 'points-v4') return invalid();
  try { validateIssuedDailyCalendarDate(date); } catch { return invalid(); }
  if (date > getPacificDailyDateString()) return notFound();
  try {
    const { active, legacy } = readOfficialDailyCompetitiveSigningKeys();
    const credential = createOfficialDailyAttemptBrowserCredential(active, legacy)
      .inspect(request.headers.get('cookie'), puzzleId);
    if (credential.kind !== 'valid') return notFound();
    const { readOrNameOfficialDailyLeaderboard } = await import('../../../../../serverOfficialDailyLeaderboard');
    const base = { puzzleId, puzzleDate: date, browserKey: credential.browserKeyDigest };
    const result = await readOrNameOfficialDailyLeaderboard(submit
      ? { ...base, kind: 'submit', displayName } : { ...base, kind: 'read' });
    if (result.ok) return respond(result.value);
    return respond({ error: result.error }, result.error === 'name_conflict' ? 409
      : result.error === 'not_eligible' ? 404 : 400);
  } catch {
    return respond({ error: 'leaderboard_unavailable' }, 503);
  }
}
