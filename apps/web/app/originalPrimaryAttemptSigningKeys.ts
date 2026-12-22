import 'server-only';
import { createHmac } from 'node:crypto';

/** Dedicated signing configuration, not the legacy Daily or named-edition key.
 * The inner progression key is derived under a separate domain as well. */
export function readOriginalPrimaryAttemptSigningKeys(
  env: Record<string, string | undefined> = process.env,
) {
  const active = env.ORIGINAL_PRIMARY_ATTEMPT_SECRET?.trim();
  if (!active || active.length < 32) throw Error('Original Primary signing unavailable.');
  let legacy: unknown = [];
  try {
    if (env.ORIGINAL_PRIMARY_ATTEMPT_LEGACY_SECRETS_JSON) {
      legacy = JSON.parse(env.ORIGINAL_PRIMARY_ATTEMPT_LEGACY_SECRETS_JSON);
    }
  } catch { throw Error('Original Primary signing unavailable.'); }
  if (!Array.isArray(legacy) || legacy.length > 8 ||
    legacy.some(key => typeof key !== 'string' || key.length < 32 || key.trim() !== key) ||
    new Set([active,...legacy]).size !== legacy.length + 1) throw Error('Original Primary signing unavailable.');
  const previous = legacy as string[];
  const inner = (key: string) => createHmac('sha256',key).update('initial-baseball:original-primary:inner-progression:v1').digest('hex');
  return { active, legacy: previous, innerActive: inner(active), innerLegacy: previous.map(inner) };
}
