import 'server-only';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { DailyCompletedAtBat } from '@initial-baseball/shared';
import { isOriginalPrimaryPuzzleId } from './originalPrimaryReplayIdentity';

const PREFIX = 'primary-daily-signed-attempt-v1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ACCOUNT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DIGEST = /^[0-9a-f]{64}$/;
const MAX_TOKEN = 4096;

export type PrimaryDailyAdmission = 'ranked' | 'practice';
export type PrimaryDailyProof = {
  version: 1;
  checkpointed?: true;
  purpose: PrimaryDailyAdmission;
  attemptId: string;
  puzzleId: string;
  puzzleDate: string;
  rulesetVersion: 'points-v4';
  startedAt: number;
  browserTag: string;
  owner: { kind: 'guest' } | { kind: 'account'; tag: string };
  progressionToken: string;
  atBats: DailyCompletedAtBat[];
};

/** Server-selected canonical checkpoint identity. Never constructed from a
 * caller's requested account or attempt ID without authoritative lookup. */
export type PrimaryAccountCheckpointKey = Readonly<{
  verifiedAccountId: string;
  attemptId: string;
  puzzleId: string;
  purpose: PrimaryDailyAdmission;
}>;

export class PrimaryDailyProofError extends Error {}
const invalid = () => new PrimaryDailyProofError('Invalid Primary Daily attempt proof.');
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function canonical(value: string | undefined): value is string {
  return !!value && /^[A-Za-z0-9_-]+$/.test(value)
    && Buffer.from(value, 'base64url').toString('base64url') === value;
}
function validDate(value: string): boolean {
  const timestamp = Date.parse(value + 'T00:00:00.000Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(timestamp)
    && new Date(timestamp).toISOString().slice(0, 10) === value;
}
function parseAtBat(value: unknown, pitchNumber: number): DailyCompletedAtBat {
  if (!record(value) || value.pitchNumber !== pitchNumber || typeof value.initials !== 'string'
    || value.initials.length < 1 || value.initials.length > 20
    || !['HR', '3B', '2B', '1B', 'BB', 'K'].includes(value.outcome as string)
    || !Number.isInteger(value.hintsRevealed) || (value.hintsRevealed as number) < 0 || (value.hintsRevealed as number) > 4
    || !Number.isInteger(value.wrongGuesses) || (value.wrongGuesses as number) < 0 || (value.wrongGuesses as number) > 3
    || !['correct', 'strikeout', 'give_up'].includes(value.resolution as string)) throw invalid();
  return { pitchNumber, initials: value.initials, outcome: value.outcome as DailyCompletedAtBat['outcome'],
    hintsRevealed: value.hintsRevealed as DailyCompletedAtBat['hintsRevealed'],
    wrongGuesses: value.wrongGuesses as number, resolution: value.resolution as DailyCompletedAtBat['resolution'] };
}
function parse(value: unknown): PrimaryDailyProof {
  if (!record(value) || value.version !== 1 || (value.checkpointed !== undefined && value.checkpointed !== true) || (value.purpose !== 'ranked' && value.purpose !== 'practice')
    || typeof value.attemptId !== 'string' || !UUID.test(value.attemptId)
    || typeof value.puzzleDate !== 'string' || !validDate(value.puzzleDate)
    || !isOriginalPrimaryPuzzleId(value.puzzleDate, value.puzzleId)
    || value.rulesetVersion !== 'points-v4' || !Number.isSafeInteger(value.startedAt) || (value.startedAt as number) < 0
    || typeof value.browserTag !== 'string' || !DIGEST.test(value.browserTag)
    || !record(value.owner) || (value.owner.kind !== 'guest' && value.owner.kind !== 'account')
    || typeof value.progressionToken !== 'string' || value.progressionToken.length === 0 || value.progressionToken.length > 4096
    || !Array.isArray(value.atBats) || value.atBats.length > 9) throw invalid();
  let owner: PrimaryDailyProof['owner'];
  if (value.owner.kind === 'guest') owner = { kind: 'guest' };
  else {
    if (typeof value.owner.tag !== 'string' || !DIGEST.test(value.owner.tag)) throw invalid();
    owner = { kind: 'account', tag: value.owner.tag };
  }
  if (value.checkpointed === true && owner.kind !== 'account') throw invalid();
  return { version: 1, ...(value.checkpointed === true ? { checkpointed: true as const } : {}), purpose: value.purpose, attemptId: value.attemptId, puzzleId: value.puzzleId,
    puzzleDate: value.puzzleDate, rulesetVersion: 'points-v4', startedAt: value.startedAt as number,
    browserTag: value.browserTag, owner, progressionToken: value.progressionToken,
    atBats: value.atBats.map((fact, i) => parseAtBat(fact, i + 1)) };
}
function equal(a: Buffer, b: Buffer) { return a.length === b.length && timingSafeEqual(a, b); }

/** Source-only, stateless provenance. A signature is NOT proof of monotonic play.
 * The trusted caller must enforce immutable puzzle admission and bounded retry policy.
 * Browser digest comes from a validated private credential, never a request field.
 * Account UUID comes from verified server Auth, never a client assertion.
 */
export function createPrimaryDailyProofCodec(secret: string, legacySecrets: readonly string[] = []) {
  const keys = [secret, ...legacySecrets];
  if (keys.some(key => key.trim().length < 32)) throw new Error('Primary Daily proof signing unavailable.');
  const mac = (message: string, key: string) => createHmac('sha256', key).update(message).digest();
  const tag = (domain: 'browser' | 'account', proof: Pick<PrimaryDailyProof, 'attemptId' | 'puzzleId'>,
    identity: string, key: string) => mac(JSON.stringify([PREFIX, domain, proof.attemptId, proof.puzzleId, identity]), key);
  function matchesTag(domain: 'browser' | 'account', proof: PrimaryDailyProof, identity: string, expected: string) {
    const actual = Buffer.from(expected, 'hex');
    return keys.reduce((matched, key) => equal(actual, tag(domain, proof, identity, key)) || matched, false);
  }
  function verifyBrowser(proof: PrimaryDailyProof, browserDigest: string) {
    if (!DIGEST.test(browserDigest) || !matchesTag('browser', proof, browserDigest, proof.browserTag)) throw invalid();
  }
  function sign(value: PrimaryDailyProof) {
    const encoded = Buffer.from(JSON.stringify(parse(value)), 'utf8').toString('base64url');
    const message = PREFIX + '.' + encoded;
    const token = message + '.' + mac(message, secret).toString('base64url');
    if (token.length > MAX_TOKEN) throw invalid();
    return token;
  }
  function verify(token: string): PrimaryDailyProof {
    if (typeof token !== 'string' || token.length > MAX_TOKEN) throw invalid();
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== PREFIX || !canonical(parts[1]) || !canonical(parts[2])) throw invalid();
    const actual = Buffer.from(parts[2], 'base64url');
    const message = PREFIX + '.' + parts[1];
    if (!keys.reduce((matched, key) => equal(actual, mac(message, key)) || matched, false)) throw invalid();
    try { return parse(JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as unknown); }
    catch { throw invalid(); }
  }
  // A stored account checkpoint may be resumed on a different browser, but
  // only for the exact verified owner, immutable lineup and canonical attempt.
  // This deliberately does not replace verifyProgression on client requests.
  function verifyAccountCheckpoint(token: string, key: PrimaryAccountCheckpointKey) {
    const proof = verify(token);
    if (!ACCOUNT_UUID.test(key.verifiedAccountId) || proof.owner.kind !== 'account'
      || proof.attemptId !== key.attemptId || proof.puzzleId !== key.puzzleId
      || proof.purpose !== key.purpose
      || !matchesTag('account', proof, key.verifiedAccountId, proof.owner.tag)) throw invalid();
    return proof;
  }
  return {
    verifyAccountCheckpoint,
    rebindActiveAccountCheckpoint(token: string, key: PrimaryAccountCheckpointKey, browserDigest: string) {
      const proof = verifyAccountCheckpoint(token, key);
      if (!DIGEST.test(browserDigest) || proof.atBats.length >= 9) throw invalid();
      return sign({ ...proof, browserTag: tag('browser', proof, browserDigest, secret).toString('hex') });
    },
    mint(input: { puzzleId: string; puzzleDate: string; purpose: PrimaryDailyAdmission; checkpointed?: true;
      startedAt: number; progressionToken: string; browserDigest: string; verifiedAccountId: string | null }): PrimaryDailyProof {
      if (!DIGEST.test(input.browserDigest) || (input.verifiedAccountId !== null && !ACCOUNT_UUID.test(input.verifiedAccountId))) throw invalid();
      const scope = { attemptId: randomUUID(), puzzleId: input.puzzleId };
      return parse({ ...scope, version: 1, ...(input.checkpointed ? { checkpointed: true } : {}), purpose: input.purpose, puzzleDate: input.puzzleDate,
        rulesetVersion: 'points-v4', startedAt: input.startedAt, progressionToken: input.progressionToken, atBats: [],
        browserTag: tag('browser', scope, input.browserDigest, secret).toString('hex'),
        owner: input.verifiedAccountId === null ? { kind: 'guest' } :
          { kind: 'account', tag: tag('account', scope, input.verifiedAccountId, secret).toString('hex') } });
    },
    sign, verify,
    verifyProgression(token: string, browserDigest: string, currentVerifiedAccount?: string | null) {
      const proof = verify(token);
      verifyBrowser(proof, browserDigest);
      // undefined: no fresh session evidence. A known sign-out or different
      // verified account must not advance a bound attempt. Final sync always
      // requires fresh authoritative verification of the original account.
      if (proof.owner.kind === 'account' && currentVerifiedAccount !== undefined
        && (currentVerifiedAccount === null || !ACCOUNT_UUID.test(currentVerifiedAccount)
          || !matchesTag('account', proof, currentVerifiedAccount, proof.owner.tag))) throw invalid();
      return proof;
    },
    verifyCompletionOwner(token: string, browserDigest: string, verifiedAccountId: string | null) {
      const proof = verify(token);
      verifyBrowser(proof, browserDigest);
      if (proof.owner.kind === 'guest') return null; // no retroclaim
      if (verifiedAccountId === null || !ACCOUNT_UUID.test(verifiedAccountId)
        || !matchesTag('account', proof, verifiedAccountId, proof.owner.tag)) throw invalid();
      return verifiedAccountId;
    },
  };
}
