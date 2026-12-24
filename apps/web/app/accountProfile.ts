import { parseCompletionDisplayName } from '@initial-baseball/shared';

export type AccountProfile = Readonly<{ alias: string | null; showAnonymous: boolean }>;
export const DEFAULT_ACCOUNT_PROFILE: AccountProfile = { alias: null, showAnonymous: false };

/** Bounded wire contract; no caller-supplied account identity. */
export function parseAccountProfile(value: unknown): AccountProfile | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== 2 || !Object.hasOwn(value, 'alias')
    || !Object.hasOwn(value, 'showAnonymous')) return null;
  const { alias, showAnonymous } = value as Record<string, unknown>;
  if (typeof showAnonymous !== 'boolean') return null;
  if (alias === null) return { alias: null, showAnonymous };
  const parsed = parseCompletionDisplayName(alias);
  // PostgreSQL text cannot represent a lone UTF-16 surrogate.
  if (!parsed.ok || /[\uD800-\uDFFF]/u.test(parsed.displayName)) return null;
  return { alias: parsed.displayName, showAnonymous };
}

export function decodeAccountProfile(value: unknown): AccountProfile | null {
  const parsed = parseAccountProfile(value);
  return parsed && parsed.alias === (value as Record<string, unknown>).alias ? parsed : null;
}

/** Legacy read shape remains compatible; new player-profile writes require a public display alias. */
export function parseNamedAccountProfile(value: unknown): AccountProfile | null {
  const profile = parseAccountProfile(value);
  return profile && profile.alias !== null && !profile.showAnonymous
    && profile.alias.toLowerCase() !== 'anonymous' ? profile : null;
}
