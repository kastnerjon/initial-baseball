import 'server-only';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const BROWSER_COOKIE = 'ib-primary-game-browser-v1';
const SESSION_COOKIE = 'ib-primary-game-session-v1';
const SESSION_SECONDS = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NONCE = /^[A-Za-z0-9_-]{43}$/;
const HEX = /^[a-f0-9]{64}$/;
const AUTH_COOKIE = /^sb-[A-Za-z0-9_-]+-auth-token(?:\.[0-9]+)?$/;
const unavailable = () => new Error('Game identity unavailable.');

function cookiePairs(header: string | null): Array<[string, string]> {
  return (header ?? '').split(';').flatMap(part => {
    const trimmed = part.trim(), index = trimmed.indexOf('=');
    return index > 0 ? [[trimmed.slice(0, index), trimmed.slice(index + 1)] as [string, string]] : [];
  });
}
function cookie(header: string | null, name: string): string | null {
  const matches = cookiePairs(header).filter(([key]) => key === name);
  if (matches.length > 1) throw unavailable();
  return matches[0]?.[1] ?? null;
}
function canonicalNonce(value: string): boolean {
  return NONCE.test(value) && Buffer.from(value, 'base64url').toString('base64url') === value;
}
function equals(left: string, right: string): boolean {
  const a = Buffer.from(left), b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
function setCookie(name: string, value: string, maxAge: number, url: string): string {
  return name + '=' + value + '; Path=/api/daily; Max-Age=' + maxAge + '; HttpOnly; SameSite=Strict'
    + (new URL(url).protocol === 'https:' ? '; Secure' : '');
}

/** The fingerprint is solely evidence of continuity of previously verified
 * cookie material. Never decodes a JWT or grants authority from a cookie name.
 */
export function gameAuthCookieFingerprint(header: string | null): string | null {
  const pairs = cookiePairs(header).filter(([name]) => AUTH_COOKIE.test(name));
  if (pairs.length === 0) return null;
  if (pairs.length > 16 || pairs.some(([, value]) => !value || value.length > 8192)
    || new Set(pairs.map(([name]) => name)).size !== pairs.length) throw unavailable();
  pairs.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return createHash('sha256').update(JSON.stringify(pairs)).digest('hex');
}

/** Host-only browser secret plus bounded Auth continuity for signed gameplay.
 * Cached evidence is never sufficient for committing an account-owned result.
 */
export function createPrimaryGameRequestCredentials(secret: string) {
  if (secret.trim().length < 32) throw unavailable();
  const mac = (domain: string, data: string) => createHmac('sha256', secret)
    .update('initial-baseball:primary-game:' + domain + ':' + data).digest('base64url');
  const digest = (nonce: string) => createHash('sha256')
    .update('initial-baseball:primary-game:browser:v1:' + nonce).digest('hex');
  return {
    browser(header: string | null, url: string, mayIssue: boolean) {
      const value = cookie(header, BROWSER_COOKIE);
      if (value === null) {
        if (!mayIssue) throw unavailable();
        const nonce = randomBytes(32).toString('base64url');
        return { browserDigest: digest(nonce),
          setCookie: setCookie(BROWSER_COOKIE, nonce + '.' + mac('browser:v1', nonce), 365 * 86400, url) };
      }
      const [nonce, signature, ...rest] = value.split('.');
      if (rest.length || !nonce || !signature || !canonicalNonce(nonce)
        || !equals(signature, mac('browser:v1', nonce))) throw unavailable();
      return { browserDigest: digest(nonce), setCookie: null };
    },
    cachedAccount(header: string | null, browserDigest: string, fingerprint: string, now: number): string | null {
      const value = cookie(header, SESSION_COOKIE);
      if (!value || value.length > 512) return null;
      const [payload, signature, ...rest] = value.split('.');
      if (rest.length || !payload || !signature || !equals(signature, mac('session:v1', payload))) return null;
      try {
        const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (!Array.isArray(claims) || claims.length !== 4) return null;
        const [account, browser, auth, expires] = claims;
        return typeof account === 'string' && UUID.test(account) && browser === browserDigest
          && auth === fingerprint && Number.isSafeInteger(expires) && expires > now
          && expires <= now + SESSION_SECONDS * 1000 ? account : null;
      } catch { return null; }
    },
    rememberAccount(account: string, browserDigest: string, fingerprint: string, now: number, url: string) {
      if (!UUID.test(account) || !HEX.test(browserDigest) || !HEX.test(fingerprint) || !Number.isSafeInteger(now)) throw unavailable();
      const payload = Buffer.from(JSON.stringify([account, browserDigest, fingerprint,
        now + SESSION_SECONDS * 1000]), 'utf8').toString('base64url');
      return setCookie(SESSION_COOKIE, payload + '.' + mac('session:v1', payload), SESSION_SECONDS, url);
    },
  };
}
