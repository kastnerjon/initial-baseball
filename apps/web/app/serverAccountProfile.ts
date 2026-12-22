import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_ACCOUNT_PROFILE, decodeAccountProfile, type AccountProfile } from './accountProfile';

export function accountProfileEnabled(): boolean {
  return process.env.ACCOUNT_PROFILE_ENABLED === 'true';
}

function decodeRow(row: unknown): AccountProfile {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Invalid profile.');
  const record = row as Record<string, unknown>;
  const profile = decodeAccountProfile({ alias: record.display_alias, showAnonymous: record.show_anonymous });
  if (!profile) throw new Error('Invalid profile.');
  return profile;
}

/** accountId comes only from the verified server session. */
export async function readAccountProfile(db: SupabaseClient, accountId: string): Promise<AccountProfile> {
  const { data, error } = await db.from('account_profiles')
    .select('display_alias,show_anonymous').eq('account_id', accountId).maybeSingle();
  if (error) throw new Error('Profile unavailable.');
  return data === null ? DEFAULT_ACCOUNT_PROFILE : decodeRow(data);
}

export async function saveAccountProfile(
  db: SupabaseClient, accountId: string, profile: AccountProfile,
): Promise<AccountProfile> {
  // Atomic full-preference saves are last-write-wins.
  const { data, error } = await db.from('account_profiles').upsert({
    account_id: accountId, display_alias: profile.alias, show_anonymous: profile.showAnonymous,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'account_id' }).select('display_alias,show_anonymous').single();
  if (error) throw new Error('Profile unavailable.');
  return decodeRow(data);
}
