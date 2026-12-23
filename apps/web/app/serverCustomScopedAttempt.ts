import 'server-only';
import { createScopedCustomAttemptCredential } from './customScopedAttemptCredential';
import { createCustomLineupV2AttemptBrowserCredential } from './customNineAttemptBrowserCredential';
import { getDailyProgressionSecret } from './dailyProgressionSecret';
import { createServerSupabaseClient } from './serverSupabaseClient';

type Scope = string | null;
type Selection = { kind: 'invalid' } | { kind: 'ready'; cookie: string | null; finish: (response: Response) => Response };

/** New partitioning is only active with the shared account-lineup context.
 * The production account-link flag by itself retains its prior behavior. */
export function scopedCustomAttemptsEnabled(env = process.env): boolean {
  return env.ACCOUNT_GAME_RESULTS_ENABLED === 'true';
}

export function expectedCustomAccountMatches(request: Request, accountId: Scope): boolean {
  return request.headers.get('x-expected-account-id') === (accountId ?? 'guest');
}

/** Bootstrap-only legacy adoption. Do not replace the legacy cookie, claim
 * unbound history as an account, or copy a foreign/deleted owner's nonce.
 * Existing scoped requests are resolved entirely locally, with the existing
 * downstream repository/read fences still responsible for authorization. */
export async function selectCustomAttemptCookie(request: Request, puzzleId: string, accountId: Scope,
  bootstrap: boolean): Promise<Selection> {
  const raw = request.headers.get('cookie');
  const secret = getDailyProgressionSecret();
  const scoped = createScopedCustomAttemptCredential(secret, puzzleId, accountId);
  const found = scoped.inspect(raw);
  if (found.kind === 'invalid') return { kind: 'invalid' };
  if (found.kind === 'valid') return { kind: 'ready', cookie: found.header, finish: response => response };
  if (!bootstrap) return { kind: 'invalid' };

  const legacy = createCustomLineupV2AttemptBrowserCredential(secret).inspect(raw, puzzleId);
  if (legacy.kind === 'invalid') return { kind: 'invalid' };
  let adopted: string | null = null;
  if (legacy.kind === 'valid') {
    const { data, error } = await createServerSupabaseClient().from('custom_nine_attempt_states')
      .select('result_account_bound,result_account_id,result_account_verified_revision,revision')
      .eq('challenge_id', puzzleId).eq('browser_key_digest', legacy.browserKeyDigest).maybeSingle();
    if (error) throw new Error('Custom legacy attempt unavailable.');
    if (data) {
      const sameOwner = accountId === null
        ? data.result_account_bound === false && data.result_account_id === null && data.result_account_verified_revision === null
        : data.result_account_bound === true && data.result_account_id === accountId
          && data.result_account_verified_revision === data.revision;
      if (sameOwner) adopted = scoped.adoptLegacy(raw, request.url);
    }
  }
  return {
    kind: 'ready', cookie: adopted === null ? scoped.withoutLegacy(raw) : raw,
    finish(response) {
      // Only a successful actual reservation/restore can establish a scope.
      // Creator preview may have no attempt; never issue a cookie for it.
      if (!response.ok) return response;
      const issued = response.headers.get('set-cookie');
      if (issued !== null) response.headers.set('set-cookie', scoped.wrapIssued(issued, request.url));
      else if (adopted !== null) response.headers.set('set-cookie', adopted);
      return response;
    },
  };
}
