import { validateIssuedDailyCalendarDate } from '@initial-baseball/daily';
import { isAuthoritativeOriginalPrimaryReadEnabled } from './originalPrimaryReadAvailability';

/** First provisioned Pacific date. Never infer this from today's clock. */
export function requiredPrimaryStart(env: Record<string, string | undefined> = process.env): string | null {
  const start = env.ORIGINAL_PRIMARY_REQUIRED_FROM;
  if (start === undefined) return null;
  validateIssuedDailyCalendarDate(start);
  if (start < '0001-01-01') throw new Error('Invalid permanent Daily cutoff.');
  if (!isAuthoritativeOriginalPrimaryReadEnabled(env)) throw new Error('Permanent Daily reader required.');
  return start;
}

/** Prepared mode requires the same explicit forward cutoff and coherent reader. */
export function requiredPreparedPrimaryStart(env: Record<string, string | undefined> = process.env): string | null {
  const mode = env.ORIGINAL_PRIMARY_RELEASE_MODE;
  if (mode === undefined || mode === 'release') return null;
  if (mode !== 'prepared') throw new Error('Invalid permanent Daily release mode.');
  const cutoff = requiredPrimaryStart(env);
  if (cutoff === null) throw new Error('Prepared Daily cutoff required.');
  return cutoff;
}
