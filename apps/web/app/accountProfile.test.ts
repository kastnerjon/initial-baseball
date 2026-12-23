import { describe, expect, it } from 'vitest';
import { DEFAULT_ACCOUNT_PROFILE, decodeAccountProfile, parseAccountProfile } from './accountProfile';

describe('account profile settings', () => {
  it('normalizes aliases, keeps anonymous independent, and permits clearing the alias', () => {
    expect(parseAccountProfile({ alias: '  The Captain  ', showAnonymous: true }))
      .toEqual({ alias: 'The Captain', showAnonymous: true });
    expect(parseAccountProfile(DEFAULT_ACCOUNT_PROFILE)).toEqual(DEFAULT_ACCOUNT_PROFILE);
    expect(parseAccountProfile({ alias: 'Anonymous', showAnonymous: false }))
      .toEqual({ alias: 'Anonymous', showAnonymous: false });
    expect(parseAccountProfile({ alias: '⚾'.repeat(32), showAnonymous: false })).not.toBeNull();
    expect(parseAccountProfile({ alias: '😀'.repeat(16), showAnonymous: false })).not.toBeNull();
  });
  it('rejects malformed, overlong, control, lone-surrogate and identity-bearing input', () => {
    for (const value of [null, {}, [], { alias: '', showAnonymous: false },
      { alias: 'x'.repeat(33), showAnonymous: false },
      { alias: 'a\u0000b', showAnonymous: false }, { alias: '\uD800', showAnonymous: false },
      { alias: '😀'.repeat(17), showAnonymous: false },
      { alias: 'Captain', showAnonymous: 'true' },
      { alias: 'Captain', showAnonymous: false, accountId: 'spoof' }]) {
      expect(parseAccountProfile(value)).toBeNull();
    }
    expect(decodeAccountProfile({ alias: ' Captain ', showAnonymous: false })).toBeNull();
  });
});
