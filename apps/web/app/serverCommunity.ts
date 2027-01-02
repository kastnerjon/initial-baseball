import 'server-only';
import { createHash } from 'node:crypto';
import { validateCustomLineupPuzzleId } from '@initial-baseball/daily';
import { parseCustomLineupTitle } from '@initial-baseball/shared';
import { isCommunityByline, type CommunityListing, type CommunityStatus } from './community';
import { gameUsernamesEnabled } from './serverGameCreators';
import { createServerSupabaseClient } from './serverSupabaseClient';

// Best-effort per-instance burst guard before Auth or service RPCs. Durable account limits live in SQL.
// Only use the platform-supplied address, discard the in-memory buckets each minute.
const hits = new Map<string, number>();
let windowId = 0;
export function communityLimited(request: Request) {
  const ip = process.env.VERCEL === '1' && request.headers.get('x-vercel-forwarded-for');
  if (!ip) return false;
  const minute = Math.floor(Date.now() / 60000);
  if (minute !== windowId) { hits.clear(); windowId = minute; }
  const key = createHash('sha256').update(minute + request.method + ip).digest('hex');
  const n = (hits.get(key) ?? 0) + 1;
  if (n === 1 && hits.size >= 4096) return true;
  hits.set(key, n);
  return n > 60;
}

export function isCommunityEnabled() {
  return process.env.COMMUNITY_LINEUPS_ENABLED === 'true' && gameUsernamesEnabled()
    && process.env.CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED === 'true';
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function puzzle(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try { validateCustomLineupPuzzleId(value); return true; } catch { return false; }
}

function validTitle(value: unknown): value is string {
  const parsed = parseCustomLineupTitle(value);
  return parsed.ok && parsed.title === value;
}
function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function instant(value: unknown) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new Error('Invalid timestamp');
  return new Date(value).toISOString();
}

type Command = { puzzleId: string } & (
  | { action: 'status' }
  | { action: 'report'; reason: 'spam' | 'spoiler' | 'abuse' }
  | { action: 'publish'; revision: number; title: string; creator: string }
  | { action: 'unlist'; revision: number }
);

export function parseCommunityCommand(value: unknown): Command | null {
  if (!record(value)) return null;
  const { puzzleId, action, reason, title, creator, revision } = value;
  if (!puzzle(puzzleId)) return null;
  const size = Object.keys(value).length;
  if (size === 2 && action === 'status') return { puzzleId, action };
  if (size === 3 && action === 'report' && (reason === 'spam' || reason === 'spoiler' || reason === 'abuse'))
    return { puzzleId, action, reason };
  if (!count(revision) || revision > 2147483647) return null;
  if (size === 3 && action === 'unlist') return { puzzleId, action, revision };
  // Legacy clients only consented to review. Require the new immediate-publication intent.
  if (size === 5 && action === 'publish' && validTitle(title) && isCommunityByline(creator))
    return { puzzleId, action, revision, title, creator };
  return null;
}

async function call(name: string, args: Record<string, unknown>, signal = AbortSignal.timeout(3500)): Promise<unknown> {
  const { data, error } = await createServerSupabaseClient().rpc(name, args).abortSignal(signal);
  if (error) throw new Error('Community unavailable');
  return data;
}

export function publicHighlight(row: Record<string,unknown>) {
  const { puzzleId, title, creator, atBats, publishedAt, creatorKey: key } = row;
  if (!puzzle(puzzleId) || !validTitle(title) || !isCommunityByline(creator) || !count(atBats)
      || atBats < 1 || atBats > 10 || !creatorKey(key)) throw new Error('Invalid public listing');
  return { puzzleId, title, creator, atBats, publishedAt: stamp(publishedAt), creatorKey: key };
}

function listing(row: unknown): CommunityListing {
  if (record(row)) {
    const { puzzleId, title, creator, atBats, publishedAt, plays, weekPlays, average } = row;
    if (puzzle(puzzleId) && validTitle(title) && isCommunityByline(creator) && count(atBats) && atBats >= 1 && atBats <= 10
      && count(plays) && count(weekPlays) && weekPlays <= plays
      && ((average === null && plays === 0) || (plays > 0 && typeof average === 'number' && average >= 0 && average <= atBats * 4)))
      return { puzzleId, title, creator, atBats, publishedAt: instant(publishedAt), plays, weekPlays, average };
  }
  throw new Error('Invalid listing');
}

export async function readCommunity(signal?: AbortSignal) {
  const result = await call('community_directory_v1', {}, signal);
  if (!record(result) || !Array.isArray(result.items) || result.items.length > 50) throw new Error('Invalid snapshot');
  return { asOf: instant(result.asOf), items: result.items.map(listing) };
}

export function creatorKey(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}

// PostgreSQL emits UTC with up to six fractional digits. Keep cursor strings lossless.
function stamp(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(value)
      || instant(value).slice(0,19) !== value.slice(0,19)) throw new Error('Invalid directory time');
  return value;
}

function micros(value: string) {
  return value.slice(0,19) + (value.match(/\.(\d+)/)?.[1] ?? '').padEnd(6,'0');
}

// Preserve whole-directory filters at the current cap. No cursor comes from the browser.
export async function creatorDirectory(key: string | null) {
  if (key !== null && !creatorKey(key)) throw new Error('Invalid creator');
  const items: (CommunityListing & { creatorKey: string })[] = [];
  const names = new Map<string,string>();
  const ids = new Set<string>();
  let asOf: string | null = null;
  let afterAt: string | null = null;
  let afterId: string | null = null;
  for (let page = 0; page < 3; page++) {
    const result: unknown = await call('community_browse_v1', {
      p_creator_key: key, p_as_of: asOf, p_after_at: afterAt, p_after_id: afterId,
    });
    if (!record(result) || !Array.isArray(result.items) || result.items.length > 20
        || items.length + result.items.length > 50) throw new Error('Invalid directory');
    asOf ??= stamp(result.asOf);
    if (result.asOf !== asOf) throw new Error('Changed cutoff');
    for (const row of result.items) {
      if (!record(row) || !creatorKey(row.creatorKey) || (key && key !== row.creatorKey))
        throw new Error('Invalid byline');
      const item = listing(row);
      const time = stamp(row.publishedAt);
      const name = names.get(row.creatorKey);
      if (ids.has(item.puzzleId) || (name && name !== item.creator) || micros(time) > micros(asOf)
          || (afterAt && (micros(time) > micros(afterAt)
            || (micros(time) === micros(afterAt) && afterId && item.puzzleId <= afterId))))
        throw new Error('Inconsistent directory');
      ids.add(item.puzzleId);
      names.set(row.creatorKey,item.creator);
      items.push({ ...item, creatorKey: row.creatorKey });
      afterAt = time;
      afterId = item.puzzleId;
    }
    const cursor = result.nextCursor;
    if (cursor === null) return { asOf, items };
    if (result.items.length !== 20 || !record(cursor) || cursor.asOf !== asOf
        || cursor.afterAt !== afterAt || cursor.afterId !== afterId) throw new Error('Invalid cursor');
  }
  throw new Error('Directory exceeds capacity');
}

// Only a verified session supplies the account. A null directory key means
// everyone, so a missing profile must end the lookup before directory access.
export async function myPublicLineups(accountId: string) {
  const { data, error } = await createServerSupabaseClient().from('account_profiles')
    .select('creator_key').eq('account_id', accountId).abortSignal(AbortSignal.timeout(1800)).maybeSingle();
  if (error) throw new Error('Creator lookup failed');
  if (data === null) return { asOf: new Date().toISOString(), items: [] };
  if (!creatorKey(data.creator_key)) throw new Error('Invalid profile');
  return creatorDirectory(data.creator_key);
}

export async function manageCommunity(command: Command, accountId: string):
Promise<CommunityStatus | 'ok' | 'missing' | 'limit' | 'blocked' | 'duplicate' | 'stale'> {
  if (command.action === 'report') {
    const data = await call('report_community_v1', {
      p_puzzle: command.puzzleId, p_reporter: accountId, p_reason: command.reason,
    });
    if (data === 'ok' || data === 'limit' || data === 'missing') return data;
    throw new Error('Invalid report');
  }
  const data = await call('community_owner_v2', {
    p_puzzle: command.puzzleId, p_owner: accountId, p_action: command.action === 'publish' ? 'submit' : command.action,
    p_revision: command.action === 'status' ? null : command.revision,
    p_title: command.action === 'publish' ? command.title : null,
    p_creator: command.action === 'publish' ? command.creator : null,
  });
  if (data === null) return 'missing';
  if (record(data)) {
    const { error, state, title, creator, revision } = data;
    if (error === 'limit' || error === 'blocked' || error === 'duplicate' || error === 'stale') return error;
    if (validTitle(title) && count(revision) && (state === 'unlisted' || state === 'pending'
      || state === 'public' || state === 'hidden' || state === 'changed'))
      return { title, creator: isCommunityByline(creator) ? creator : null, state, revision };
  }
  throw new Error('Invalid status');
}
