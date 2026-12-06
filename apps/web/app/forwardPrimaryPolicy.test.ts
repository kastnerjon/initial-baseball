import { expect, it } from 'vitest';
import { requiredPrimaryStart } from './forwardPrimaryPolicy';

it('preserves the existing rollout unless a valid date and authoritative reader are configured', () => {
  expect(requiredPrimaryStart({})).toBeNull();
  const env = { ORIGINAL_PRIMARY_REQUIRED_FROM: '2026-12-07' };
  expect(() => requiredPrimaryStart(env)).toThrow();
  const enabled = { ...env, ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED: 'true' };
  expect(requiredPrimaryStart(enabled)).toBe('2026-12-07');
  for (const value of ['', '2026-02-30', '12/7', '0000-01-01']) {
    expect(() => requiredPrimaryStart({ ...enabled, ORIGINAL_PRIMARY_REQUIRED_FROM: value })).toThrow();
  }
});
