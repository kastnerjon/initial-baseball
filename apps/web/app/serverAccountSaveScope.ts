import 'server-only';
import { createHmac } from 'node:crypto';
import { getDailyProgressionSecret } from './dailyProgressionSecret';

// Browser save partition only. Always use the configured origin and verified session.
export function accountSaveScope(origin: string, accountId: string) {
  return createHmac('sha256', getDailyProgressionSecret())
    .update(JSON.stringify(['initial-baseball:account-local-save:v1', origin, accountId])).digest('hex');
}
