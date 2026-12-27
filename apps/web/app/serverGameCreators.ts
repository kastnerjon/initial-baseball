import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseCompletionDisplayName, parseCustomLineupTitle } from '@initial-baseball/shared';
import { createServerSupabaseClient } from './serverSupabaseClient';

export function gameUsernamesEnabled() {
  return process.env.CREATOR_AUTH_ENABLED === 'true'
    && process.env.CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED === 'true'
    && process.env.ACCOUNT_PROFILE_ENABLED === 'true';
}

function publicName(value: unknown): string | null {
  const parsed = parseCompletionDisplayName(value);
  return parsed.ok && parsed.displayName === value && !parsed.displayName.includes('@')
    && parsed.displayName.toLowerCase() !== 'anonymous' ? parsed.displayName : null;
}

// Resolve current owners from exact links only. Never return an account key.
async function lookup(db: SupabaseClient, ids: string[], profiles: boolean) {
  const signal = AbortSignal.timeout(1800);
  const issued = await db.from('custom_nine_issued_challenges')
    .select('puzzle_id,creator_account_id,display_title').in('puzzle_id', ids)
    .eq('schema_version', 2).eq('ruleset_version', 'points-v4').abortSignal(signal);
  if (issued.error) throw new Error('Creator lookup failed');
  const owners = new Map<string,string>();
  const names: Record<string,string> = {};
  const titles: Record<string,string> = {};
  for (const row of issued.data) {
    if (!ids.includes(row.puzzle_id)) continue;
    const title = parseCustomLineupTitle(row.display_title);
    if (title.ok) titles[row.puzzle_id] = title.title;
    if (row.creator_account_id) owners.set(row.puzzle_id, row.creator_account_id);
  }
  if (!owners.size) return { names, titles };
  if (profiles) {
    const users = await db.from('account_profiles').select('account_id,display_alias,show_anonymous')
      .in('account_id', [...new Set(owners.values())]).abortSignal(signal);
    if (users.error) throw new Error('Creator lookup failed');
    const byOwner = new Map<string,string>();
    for (const row of users.data) {
      const name = publicName(row.display_alias);
      if (row.show_anonymous === false && name) byOwner.set(row.account_id, name);
    }
    for (const [id, owner] of owners) {
      const name = byOwner.get(owner);
      if (name) names[id] = name;
    }
  } else {
    const aliases = await db.from('custom_lineup_v2_creator_aliases')
      .select('puzzle_id,creator_account_id,display_alias').in('puzzle_id', ids).abortSignal(signal);
    if (aliases.error) throw new Error('Creator lookup failed');
    for (const row of aliases.data) {
      if (!row.creator_account_id || owners.get(row.puzzle_id) !== row.creator_account_id) continue;
      const name = publicName(row.display_alias);
      if (name) names[row.puzzle_id] = name;
    }
  }
  return { names, titles };
}

export async function publicCreators(db: SupabaseClient, ids: string[]) {
  return (await lookup(db, ids, gameUsernamesEnabled())).names;
}

export async function lineupWithUsername(id: string) {
  if (!gameUsernamesEnabled()) return null;
  try {
    const { names, titles } = await lookup(createServerSupabaseClient(), [id], true);
    return { title: titles[id] ?? null, creatorAlias: names[id] ?? null };
  } catch { return null; }
}
