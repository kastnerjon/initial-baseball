import 'server-only';
import { validateCustomLineupPuzzleId } from '@initial-baseball/daily';
import { requireDailyAdminPrincipal } from './dailyAdminAuthorization';
import { isCommunityEnabled } from './serverCommunity';
import { createServerSupabaseClient } from './serverSupabaseClient';

type Entry = { puzzle_id: string; revision: number; title: string; byline: string; reports: number };

function validId(id: unknown): id is string {
  if (typeof id !== 'string') return false;
  try { validateCustomLineupPuzzleId(id); return true; } catch { return false; }
}

function entry(value: unknown): Entry {
  if (value && typeof value === 'object') {
    const { puzzle_id, revision, title, byline, reports } = value as Entry;
    if (validId(puzzle_id) && typeof title === 'string' && typeof byline === 'string'
      && Number.isSafeInteger(revision) && revision > 0 && Number.isSafeInteger(reports) && reports >= 0)
      return { puzzle_id, revision, title, byline, reports };
  }
  throw new Error('Invalid community entry');
}

export function communityAdmin(authorization: string | null) {
  requireDailyAdminPrincipal(authorization);
  if (!isCommunityEnabled()) throw new Error('Community unavailable');
  return {
    async list(): Promise<Entry[]> {
      const { data, error } = await createServerSupabaseClient().rpc('admin_community_list_v1')
        .abortSignal(AbortSignal.timeout(3500));
      if (error || !Array.isArray(data)) throw new Error('Community list unavailable');
      return data.map(entry);
    },
    async hide(body: string) {
      const form = new URLSearchParams(body);
      const puzzle = form.get('puzzle');
      const revision = form.get('revision');
      if (form.size !== 2 || !validId(puzzle) || !revision || !/^[1-9]\d{0,9}$/.test(revision)
        || Number(revision) > 2147483647) return 'invalid';
      const { data, error } = await createServerSupabaseClient().rpc('admin_community_hide_v1', {
        p_puzzle: puzzle, p_revision: Number(revision),
      }).abortSignal(AbortSignal.timeout(3500));
      if (error || typeof data !== 'boolean') throw new Error('Community removal unavailable');
      return data ? 'removed' : 'stale';
    },
  };
}
