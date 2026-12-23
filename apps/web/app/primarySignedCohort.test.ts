import { describe, expect, it } from 'vitest';
import { isPrimarySignedCohort, primarySignedCutover } from './primarySignedCohort';
describe('shared protected game cohort', () => {
  const scope = { puzzleId: 'daily-2026-12-23-editorial-abcdef01', puzzleDate: '2026-12-23', rulesetVersion: 'points-v4' };
  it('defaults off and admits only prospective exact original points-v4', () => {
    expect(primarySignedCutover({})).toBeNull();
    expect(isPrimarySignedCohort(scope, null)).toBe(false);
    expect(isPrimarySignedCohort(scope, '2026-12-23')).toBe(true);
    expect(isPrimarySignedCohort(scope, '2026-12-24')).toBe(false);
    for (const invalid of [{ ...scope, puzzleId: 'daily-ed-v1-example' },
      { ...scope, puzzleDate: '2026-12-24' }, { ...scope, rulesetVersion: 'points-v3' }]) {
      expect(isPrimarySignedCohort(invalid, '2026-12-23')).toBe(false);
    }
    expect(() => primarySignedCutover({ PRIMARY_DAILY_SIGNED_FROM: '2026-02-30' })).toThrow();
  });
});
