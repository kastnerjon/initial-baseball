import 'server-only';
import { validateCustomLineupPuzzleId } from '@initial-baseball/daily';
import { parseCustomLineupTitle } from '@initial-baseball/shared';
import { isCommunityByline, type CommunityListing, type CommunityStatus } from './community';
import { gameUsernamesEnabled } from './serverGameCreators';
import { createServerSupabaseClient } from './serverSupabaseClient';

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

async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await createServerSupabaseClient().rpc(name, args).abortSignal(AbortSignal.timeout(3500));
  if (error) throw new Error('Community unavailable');
  return data;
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

export async function readCommunity() {
  const result = await call('community_directory_v1', {});
  if (!record(result) || !Array.isArray(result.items) || result.items.length > 50) throw new Error('Invalid snapshot');
  return { asOf: instant(result.asOf), items: result.items.map(listing) };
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
