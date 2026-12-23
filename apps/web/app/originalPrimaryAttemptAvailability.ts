import { automaticDailyLeaderboardCutover } from './dailyAnonymousLeaderboardPolicy';

type Environment=Record<string,string|undefined>;
/** Keep restores available during ranking read rollback; never reopen old
 * cohorts or reserve new games before the existing automatic-entry cutoff. */
export function originalPrimaryAttemptUiEnabled(date:string,env:Environment=process.env) {
  return env.ORIGINAL_PRIMARY_ATTEMPT_UI_ENABLED==='true'
    && env.ORIGINAL_PRIMARY_ATTEMPT_TRANSPORT_ENABLED==='true'
    && automaticDailyLeaderboardCutover(date,{...env,DAILY_ANONYMOUS_LEADERBOARD_READ_ROLLBACK:'false'})!==null;
}
export function originalPrimaryAttemptNewStartsEnabled(date:string,env:Environment=process.env) {
  return originalPrimaryAttemptUiEnabled(date,env) && env.ORIGINAL_PRIMARY_ATTEMPT_NEW_STARTS_ENABLED==='true'
    && automaticDailyLeaderboardCutover(date,env)!==null;
}
