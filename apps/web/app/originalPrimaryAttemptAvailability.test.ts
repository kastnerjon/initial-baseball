import {describe,it,expect} from 'vitest';
import {originalPrimaryAttemptUiEnabled,originalPrimaryAttemptNewStartsEnabled} from './originalPrimaryAttemptAvailability';
const enabled={ORIGINAL_PRIMARY_ATTEMPT_UI_ENABLED:'true',ORIGINAL_PRIMARY_ATTEMPT_TRANSPORT_ENABLED:'true',
  ORIGINAL_PRIMARY_ATTEMPT_NEW_STARTS_ENABLED:'true',DAILY_ANONYMOUS_LEADERBOARD_FROM:'2026-12-23'};
describe('Original Primary forward rollout',()=>{
  it('defaults off and never admits older cohorts',()=>{
    expect(originalPrimaryAttemptUiEnabled('2026-12-23',{})).toBe(false);
    expect(originalPrimaryAttemptNewStartsEnabled('2026-12-22',enabled)).toBe(false);
    expect(originalPrimaryAttemptUiEnabled('2026-12-22',enabled)).toBe(false);
    expect(originalPrimaryAttemptNewStartsEnabled('2026-12-23',enabled)).toBe(true);
  });
  it('closes starts without stranding verified restores during rollback',()=>{
    for(const env of [{...enabled,ORIGINAL_PRIMARY_ATTEMPT_NEW_STARTS_ENABLED:'false'},
      {...enabled,DAILY_ANONYMOUS_LEADERBOARD_READ_ROLLBACK:'true'}]) {
      expect(originalPrimaryAttemptUiEnabled('2026-12-23',env)).toBe(true);
      expect(originalPrimaryAttemptNewStartsEnabled('2026-12-23',env)).toBe(false);
    }
  });
});
