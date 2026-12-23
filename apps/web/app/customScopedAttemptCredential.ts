import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { validateCustomLineupPuzzleId } from '@initial-baseball/daily';
import { createCustomLineupV2AttemptBrowserCredential } from './customNineAttemptBrowserCredential';

type Scope = string | null;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LEGACY = 'ib-custom-lineup-v2-attempt-';
const PAIR = /^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/;
const invalid = () => new Error('Invalid scoped Custom credential.');
function parts(header: string | null): string[] {
  return (header ?? '').split(';').map(x => x.trim()).filter(Boolean);
}
function matches(part: string, name: string) {
  return part.slice(0, part.indexOf('=') < 0 ? part.length : part.indexOf('=')) === name;
}
function value(header: string | null, name: string): string | null {
  const entries = parts(header).filter(x => matches(x, name));
  if (entries.length > 1) throw invalid();
  return entries[0]?.slice(name.length + 1) ?? null;
}
function equal(a: string, b: string) {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Account scope is server-verified, never obtained from the cookie. Wrap an
 * existing signed nonce without changing its DB digest or canonical attempt.
 * Scope-bound MAC prevents renaming/copying a guest credential into an account
 * cookie. The cookie name is a pseudonymous per-lineup selector. */
export function createScopedCustomAttemptCredential(secret: string, puzzleId: string, scope: Scope) {
  validateCustomLineupPuzzleId(puzzleId);
  if (secret.trim().length < 32 || (scope !== null && !UUID.test(scope))) throw invalid();
  const legacy = LEGACY + puzzleId;
  const mac = (domain: string, material: string) => createHmac('sha256', secret)
    .update(JSON.stringify(['initial-baseball:custom-scoped-attempt:v1', domain, puzzleId, scope, material]))
    .digest('base64url');
  const name = 'ib-custom-lineup-v2-scoped-' + mac('name', '');
  const base = createCustomLineupV2AttemptBrowserCredential(secret);
  function withoutLegacy(header: string | null) {
    return parts(header).filter(part => !matches(part, legacy)).join('; ');
  }
  function normalized(header: string | null, pair: string) {
    const rest = withoutLegacy(header);
    return (rest ? rest + '; ' : '') + legacy + '=' + pair;
  }
  function wrap(pair: string, url: string) {
    if (!PAIR.test(pair) || base.inspect(legacy + '=' + pair, puzzleId).kind !== 'valid') throw invalid();
    return name + '=' + pair + '.' + mac('value', pair)
      + '; Path=/api/custom-lineup/challenges/' + puzzleId + '; Max-Age=31536000; HttpOnly; SameSite=Strict'
      + (new URL(url).protocol === 'https:' ? '; Secure' : '');
  }
  return {
    withoutLegacy,
    inspect(header: string | null): { kind: 'absent' | 'invalid' } | { kind: 'valid'; header: string } {
      try {
        const raw = value(header, name);
        if (raw === null) return { kind: 'absent' };
        const [nonce, signature, outer, ...rest] = raw.split('.');
        const pair = nonce + '.' + signature;
        if (rest.length || !outer || !PAIR.test(pair) || !equal(outer, mac('value', pair))
          || base.inspect(legacy + '=' + pair, puzzleId).kind !== 'valid') return { kind: 'invalid' };
        return { kind: 'valid', header: normalized(header, pair) };
      } catch { return { kind: 'invalid' }; }
    },
    adoptLegacy(header: string | null, url: string): string {
      const pair = value(header, legacy);
      if (!pair) throw invalid();
      return wrap(pair, url);
    },
    wrapIssued(setCookie: string, url: string): string {
      const pair = value(setCookie.split(';')[0] ?? null, legacy);
      if (!pair) throw invalid();
      return wrap(pair, url);
    },
  };
}
