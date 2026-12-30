import 'server-only';
import { createHmac } from 'node:crypto';
import { createDailyProgressionTokenCodec, type DailyProgressionTokenCodec } from './dailyProgressionToken';

// A fixed noncalendar sentinel only for the legacy Daily claims shape.
// It is not an issuance date and is never included in the public response.
export const CUSTOM_NINE_SESSION_DATE = '1970-01-01';
const CUSTOM_SIGNING_DOMAIN = 'initial-baseball:custom-nine:progression:v1';

export function createCustomNineProgressionTokens(secret: string): DailyProgressionTokenCodec {
  const domainSecret = createHmac('sha256', secret).update(CUSTOM_SIGNING_DOMAIN).digest('hex');
  return createDailyProgressionTokenCodec(domainSecret);
}

const SIGNING_DOMAIN = 'initial-baseball:custom-lineup-v2:progression:v1';

/** An independent signing domain and explicit 10-pitch limit; Daily/v1 stay nine-only. */
export function createCustomLineupV2ProgressionTokens(secret: string) {
  // Check master-key strength before HMAC domain derivation: the resulting
  // digest length says nothing about the entropy of the input secret.
  if (secret.length < 32) throw new Error('Custom Lineup progression secret must be at least 32 characters.');
  const domainSecret = createHmac('sha256', secret).update(SIGNING_DOMAIN).digest('hex');
  return createDailyProgressionTokenCodec(domainSecret, 10);
}
