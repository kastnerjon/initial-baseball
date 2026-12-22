import { describe, expect, it, vi } from 'vitest';
import { readOriginalPrimaryAttemptSigningKeys } from './originalPrimaryAttemptSigningKeys';
import { createDailyProgressionTokenCodec } from './dailyProgressionToken';
vi.mock('server-only', () => ({}));
const ACTIVE='original-primary-active-key-0123456789';
const OLD='original-primary-legacy-key-0123456789';
const env={ORIGINAL_PRIMARY_ATTEMPT_SECRET:ACTIVE};
describe('Original Primary key separation',()=>{
  it('uses a separate inner signing domain, retains explicitly rotated keys',()=>{
    const keys=readOriginalPrimaryAttemptSigningKeys({...env,ORIGINAL_PRIMARY_ATTEMPT_LEGACY_SECRETS_JSON:JSON.stringify([OLD])});
    const old=readOriginalPrimaryAttemptSigningKeys({ORIGINAL_PRIMARY_ATTEMPT_SECRET:OLD});
    expect(keys.innerActive).not.toBe(ACTIVE);
    expect(keys.innerLegacy).toEqual([old.innerActive]);
    const inner=createDailyProgressionTokenCodec(keys.innerActive);
    const token=inner.sign({version:1,puzzleId:'daily-2026-12-22-editorial-abcdef01',puzzleDate:'2026-12-22',
      rulesetVersion:'points-v4',pitchNumber:1,revealCount:0,strikeCount:0,outCount:0,completed:false});
    expect(()=>createDailyProgressionTokenCodec(ACTIVE).verify(token)).toThrow();
  });
  it('fails closed for missing, weak, malformed and repeated keys',()=>{
    expect(()=>readOriginalPrimaryAttemptSigningKeys({})).toThrow();
    expect(()=>readOriginalPrimaryAttemptSigningKeys({ORIGINAL_PRIMARY_ATTEMPT_SECRET:'short'})).toThrow();
    for(const invalid of ['not json','{}',JSON.stringify([ACTIVE]),JSON.stringify([OLD,OLD]),JSON.stringify(['short'])])
      expect(()=>readOriginalPrimaryAttemptSigningKeys({...env,ORIGINAL_PRIMARY_ATTEMPT_LEGACY_SECRETS_JSON:invalid})).toThrow();
  });
});
