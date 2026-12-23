import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { createPrimaryGameRequestCredentials, gameAuthCookieFingerprint } from './primaryGameRequestCredentials';

const c = createPrimaryGameRequestCredentials('test-secret-for-game-credentials-123456789');
const url = 'https://game.example/api/daily/resolve';
const owner = '123e4567-e89b-42d3-a456-426614174099';
const now = 1700000000000;
const auth = 'sb-example-auth-token.0=one; sb-example-auth-token.1=two';
const fp = gameAuthCookieFingerprint(auth)!;
const cookie = (header: string | null) => header!.split(';')[0]!;
describe('primary game request credentials', () => {
  it('issues an opaque host-only browser cookie, reuses the digest and rejects tampering or missing signed identity', () => {
    const a = c.browser(null, url, true);
    expect(a.setCookie).toContain('HttpOnly; SameSite=Strict; Secure');
    expect(a.setCookie).not.toContain('Domain=');
    expect(c.browser(cookie(a.setCookie), url, false)).toEqual({ browserDigest: a.browserDigest, setCookie: null });
    expect(() => c.browser(null, url, false)).toThrow();
    expect(() => c.browser(cookie(a.setCookie) + 'x', url, true)).toThrow();
    expect(() => c.browser(cookie(a.setCookie) + '; ' + cookie(a.setCookie), url, false)).toThrow();
  });
  it('only reuses verified session evidence for the same unchanged auth material and browser, for five minutes', () => {
    const browser = c.browser(null, url, true);
    const session = c.rememberAccount(owner, browser.browserDigest, fp, now, url);
    expect(c.cachedAccount(cookie(session), browser.browserDigest, fp, now + 1)).toBe(owner);
    expect(c.cachedAccount(cookie(session), browser.browserDigest, fp, now + 300000)).toBeNull();
    expect(c.cachedAccount(cookie(session), 'a'.repeat(64), fp, now + 1)).toBeNull();
    expect(c.cachedAccount(cookie(session), browser.browserDigest, gameAuthCookieFingerprint('sb-example-auth-token=other')!, now + 1)).toBeNull();
    expect(c.cachedAccount(cookie(session) + 'x', browser.browserDigest, fp, now + 1)).toBeNull();
    expect(gameAuthCookieFingerprint(null)).toBeNull();
    expect(gameAuthCookieFingerprint('other=value')).toBeNull();
    expect(gameAuthCookieFingerprint('sb-example-auth-token.1=two; sb-example-auth-token.0=one')).toBe(fp);
    expect(() => gameAuthCookieFingerprint(auth + '; sb-example-auth-token.0=duplicate')).toThrow();
  });
});
