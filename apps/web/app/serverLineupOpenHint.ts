import 'server-only';
import { headers } from 'next/headers';
import { gameAuthCookieFingerprint } from './primaryGameRequestCredentials';

/** A cookieless server request can open guest gameplay immediately. The
 * presence of auth cookie material is only a hint to verify, not identity.
 */
export async function lineupOpenNeedsAccountVerification(): Promise<boolean> {
  try { return gameAuthCookieFingerprint((await headers()).get('cookie')) !== null; }
  catch { return true; }
}
