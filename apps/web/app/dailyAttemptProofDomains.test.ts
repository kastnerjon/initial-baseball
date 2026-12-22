import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createDailyProgressionTokenCodec } from './dailyProgressionToken';
import { createOfficialDailyCompetitiveProofCodec, OfficialDailyCompetitiveProofError, type OfficialDailyCompetitiveProof } from './officialDailyCompetitiveProof';
import { createOriginalPrimaryAttemptProofCodec, OriginalPrimaryAttemptProofError, type OriginalPrimaryAttemptProof } from './originalPrimaryAttemptProof';

const secret = 'test-daily-proof-secret-0123456789abcdef';
const date = '2026-12-22';
const primary = 'daily-2026-12-22-editorial-abcdef01';
const edition = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
const attempt = '3f3adba3-1405-4ffd-9cb9-082146a47814';
const codec = createOriginalPrimaryAttemptProofCodec(secret);
const named = createOfficialDailyCompetitiveProofCodec(secret);
const tokens = createDailyProgressionTokenCodec(secret);
function inner(puzzleId: string): string {
  return tokens.sign({version: 1, puzzleId, puzzleDate: date,
    rulesetVersion: 'points-v4', pitchNumber: 1, revealCount: 0, strikeCount: 0,
    outCount: 0, completed: false});
}
function proof(overrides: Partial<OriginalPrimaryAttemptProof> = {}): OriginalPrimaryAttemptProof {
  return { version: 1, purpose: 'original-primary', attemptId: attempt,
    puzzleId: primary, puzzleDate: date, rulesetVersion: 'points-v4',
    startedAt: Date.parse(date + 'T12:00:00Z'), progressionToken: inner(primary), atBats: [], ...overrides };
}
function namedProof(): OfficialDailyCompetitiveProof {
  return {...proof(), purpose: 'live', puzzleId: edition, progressionToken: inner(edition)};
}
describe('Daily proof domains', () => {
  it('preserves the existing named-edition wire format exactly', () => {
    const value = namedProof();
    const payload = Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
    const message = 'official-daily-competitive-proof-v1.' + payload;
    const legacy = message + '.' + createHmac('sha256', secret).update(message).digest('base64url');
    expect(named.sign(value)).toBe(legacy);
    expect(named.verify(legacy)).toEqual(value);
  });
  it('round trips a sealed original identity, without signing injected identity data', () => {
    const value = proof();
    const token = codec.sign({...value, accountId: attempt, browserKey: 'private'} as OriginalPrimaryAttemptProof);
    expect(codec.verify(token)).toEqual(value);
    const payload = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8'));
    expect(payload).not.toHaveProperty('accountId');
    expect(payload).not.toHaveProperty('browserKey');
  });
  it('rejects crossed domains even with the same secret', () => {
    expect(() => named.verify(codec.sign(proof()))).toThrow(OfficialDailyCompetitiveProofError);
    expect(() => codec.verify(named.sign(namedProof()))).toThrow(OriginalPrimaryAttemptProofError);
    expect(() => codec.sign(proof({puzzleId: edition}))).toThrow(OriginalPrimaryAttemptProofError);
    expect(() => named.sign({...namedProof(), puzzleId: primary})).toThrow(OfficialDailyCompetitiveProofError);
  });
  it('rejects wrong dates, invalid calendar dates, nonsealed IDs and malformed attempts', () => {
    for (const invalid of [
      proof({puzzleDate: '2026-12-23'}), proof({puzzleDate: '2026-02-30', puzzleId: 'daily-2026-02-30-editorial-abcdef01'}),
      proof({puzzleId: 'archive-beta-v1-daily-2026-12-22'}), proof({puzzleId: 'daily-2026-12-22'}),
      proof({attemptId: 'not-a-uuid'}),
    ]) expect(() => codec.sign(invalid)).toThrow(OriginalPrimaryAttemptProofError);
  });
  it('rejects attempt and facts tampering; permits explicit old-key rotation', () => {
    const token = codec.sign(proof());
    const parts = token.split('.');
    const payload = {...proof(), attemptId: '6077ee21-9370-4cf3-aa21-74c50b485591'};
    expect(() => codec.verify(parts[0] + '.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.' + parts[2])).toThrow(OriginalPrimaryAttemptProofError);
    const tamperedFacts = {...proof(), atBats: [{pitchNumber: 1, initials: 'HP', outcome: 'HR', hintsRevealed: 0, wrongGuesses: 0, resolution: 'correct'}]};
    expect(() => codec.verify(parts[0] + '.' + Buffer.from(JSON.stringify(tamperedFacts)).toString('base64url') + '.' + parts[2])).toThrow(OriginalPrimaryAttemptProofError);
    const newSecret = 'new-daily-proof-secret-0123456789abcdef';
    expect(() => createOriginalPrimaryAttemptProofCodec(newSecret).verify(token)).toThrow(OriginalPrimaryAttemptProofError);
    expect(createOriginalPrimaryAttemptProofCodec(newSecret, [secret]).verify(token)).toEqual(proof());
  });
});
