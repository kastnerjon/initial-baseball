import 'server-only';

/** Operational pause, not schema rollback. Retain existing readers, writes
 * and terminal recovery. Never start parallel browser-only account attempts. */
export function accountActiveGameAdmissionsPaused(env: Record<string,string|undefined> = process.env): boolean {
  return env.ACCOUNT_ACTIVE_GAME_ADMISSIONS_PAUSED === 'true';
}
