import { describe, expect, it, vi } from 'vitest';
import type { CanonicalPlayerReveal } from '@initial-baseball/baseball-data/runtime';
import { DEFAULT_DAILY_HINT_CONFIG, DEFAULT_DAILY_STATS_HINT_CONFIG } from '@initial-baseball/shared';
import type { DailyRuntimePuzzle } from './dailyRuntimeContracts';
import { createDailyProgressionTokenCodec } from './dailyProgressionToken';
import { createPrimaryDailyProofCodec } from './primaryDailyAttemptProof';
import { createPrimaryDailySignedRuntime } from './primaryDailySignedRuntime';
import { createOfficialDailyCompetitiveProofCodec } from './officialDailyCompetitiveProof';
import { gzipSync } from 'node:zlib';
import { createPrimaryDailyCompletionService, type PrimaryDailyCompletionStore } from './primaryDailyCompletionService';
vi.mock('server-only', () => ({}));

const DATE = '2026-12-22';
const ID = 'daily-' + DATE + '-editorial-abcdef01';
const ACCOUNT = 'acfa597c-c32a-4d52-8e33-7fa70127cc7f';
const OTHER = '907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
const NOW = new Date(DATE + 'T12:00:00Z');
const SECRET = 'primary-signed-test-secret-0123456789';
const ANSWER = 'ibp_ab000000000000000000';
const WRONG = 'ibp_cd000000000000000000';
const BROWSER = 'a'.repeat(64);
const proofs = createPrimaryDailyProofCodec(SECRET);
function frozen(): DailyRuntimePuzzle {
  return { id: ID, puzzleDate: DATE, puzzleNumber: 240, status: 'scheduled', originalPrimarySealed: true,
    hintConfig: DEFAULT_DAILY_HINT_CONFIG, statsHintConfig: DEFAULT_DAILY_STATS_HINT_CONFIG,
    pitches: Array.from({ length: 9 }, (_, i) => ({ pitchNumber: i + 1,
      player: { playerId: ANSWER, fullName: 'Hidden Player', displayName: 'Hidden Player',
        initials: 'HP', kind: 'hitter' as const, primaryPosition: 'CF' },
      hints: { main_decade: i === 0 ? 'FIRST HINT' : 'FUTURE HINT', teams: 'NYM', position: 'CF', stats: '3 HR' },
    })) };
}
function rig(options: { browserDigest?: string; currentVerifiedAccount?: string | null; puzzle?: DailyRuntimePuzzle } = {}) {
  const reveal = { playerId: ANSWER, displayName: 'Hidden Player', playerType: 'hitter',
    career: { primaryPosition: 'CF', firstSeason: 2000, lastSeason: 2001, teamIds: [],
      batting: null, pitching: null, advanced: null }, seasons: [] } as unknown as CanonicalPlayerReveal;
  return createPrimaryDailySignedRuntime({ frozenPuzzle: options.puzzle ?? frozen(),
    browserDigest: options.browserDigest ?? BROWSER, ...(options.currentVerifiedAccount === undefined ? {} : { currentVerifiedAccount: options.currentVerifiedAccount }),
    progressionTokens: createDailyProgressionTokenCodec(SECRET), secret: SECRET, now: () => NOW,
    resolveLegacyPlayerId: id => id, getCanonicalReveal: () => reveal });
}
async function start(account: string | null = ACCOUNT) {
  return rig().start({ purpose: 'ranked', verifiedAccountId: account });
}
async function complete(account: string | null = ACCOUNT) {
  const game = rig();
  let token = (await start(account)).progressionToken;
  for (let i = 0; i < 9; i++) token = (await game.resolveAtBat({ progressionToken: token, giveUp: true })).progressionToken;
  return token;
}
describe('source-only stateless Primary Daily signed attempts', () => {
  it('keeps hints local and does not disclose answers, future clues or account/browser IDs', async () => {
    const boot = await start();
    const encoded = JSON.stringify(boot);
    expect(encoded).not.toContain(ANSWER);
    expect(encoded).not.toContain('FUTURE HINT');
    expect(boot.hintBundle.hints).toHaveLength(4);
    expect(boot.hintBundle.checkpoints).toHaveLength(4);
    const token = boot.hintBundle.checkpoints[1]!.progressionToken;
    const decoded = JSON.stringify(proofs.verify(token));
    expect(decoded).not.toContain(ACCOUNT);
    expect(decoded).not.toContain(BROWSER);
    const wrong = await rig().resolveAtBat({ progressionToken: token, submittedPlayerId: WRONG });
    expect(wrong.result.kind).toBe('incorrect');
    expect(proofs.verify(wrong.progressionToken).atBats).toEqual([]);
    expect(wrong.hintBundle?.revealedCount).toBe(2);
    const correct = await rig().resolveAtBat({ progressionToken: wrong.progressionToken, submittedPlayerId: ANSWER });
    expect(proofs.verify(correct.progressionToken).atBats).toMatchObject([{ pitchNumber: 1, hintsRevealed: 2, wrongGuesses: 1, resolution: 'correct' }]);
  });
  it('admits the first actual action without resetting pre-guess hint depth or a start request', async () => {
    const inner = createDailyProgressionTokenCodec(SECRET);
    const initial = inner.verify(proofs.verify((await start()).progressionToken).progressionToken);
    const game = rig({ currentVerifiedAccount: ACCOUNT });
    for (const revealCount of [0, 1, 2, 3, 4] as const) {
      const token = inner.sign({ ...initial, revealCount });
      const response = await game.admitAndResolve({ progressionToken: token, submittedPlayerId: ANSWER },
        { purpose: 'ranked', verifiedAccountId: ACCOUNT });
      expect(proofs.verify(response.progressionToken).atBats).toMatchObject([
        { pitchNumber: 1, hintsRevealed: revealCount, resolution: 'correct', wrongGuesses: 0 },
      ]);
    }
    const token = inner.sign(initial);
    const guest = await rig({ currentVerifiedAccount: null }).admitAndResolve({ progressionToken: token, giveUp: true },
      { purpose: 'ranked', verifiedAccountId: null });
    expect(proofs.verify(guest.progressionToken).owner).toEqual({ kind: 'guest' });
    for (const changed of [{ ...initial, pitchNumber: 2 }, { ...initial, strikeCount: 1 as const },
      { ...initial, completed: true }, { ...initial, puzzleId: ID + 'wrong' }]) {
      await expect(game.admitAndResolve({ progressionToken: inner.sign(changed), giveUp: true },
        { purpose: 'ranked', verifiedAccountId: ACCOUNT })).rejects.toThrow();
    }
    await expect(game.admitAndResolve({ progressionToken: token, giveUp: true },
      { purpose: 'ranked', verifiedAccountId: OTHER })).rejects.toThrow();
    await expect(rig().admitAndResolve({ progressionToken: token, giveUp: true },
      { purpose: 'ranked', verifiedAccountId: ACCOUNT })).rejects.toThrow();
  });
  it('rejects tampering, a different browser, known account switch or sign-out, and other exact IDs', async () => {
    const token = (await start()).progressionToken;
    for (const other of [rig({ browserDigest: 'b'.repeat(64) }), rig({ currentVerifiedAccount: OTHER }),
      rig({ currentVerifiedAccount: null }), rig({ puzzle: { ...frozen(), id: 'daily-' + DATE + '-editorial-abcdef02' } })]) {
      await expect(other.resolveAtBat({ progressionToken: token, giveUp: true })).rejects.toThrow();
    }
    const [prefix, , sig] = token.split('.');
    const altered = { ...proofs.verify(token), purpose: 'practice' };
    expect(() => proofs.verify(prefix + '.' + Buffer.from(JSON.stringify(altered)).toString('base64url') + '.' + sig)).toThrow();
    expect(() => createOfficialDailyCompetitiveProofCodec(SECRET).verify(token)).toThrow();
  });
  it('requires a complete transcript and the same freshly verified owner, never retroclaims guests', async () => {
    const active = await start();
    expect(() => rig().verifyCompleted(active.progressionToken, ACCOUNT)).toThrow();
    const terminal = await complete();
    expect(rig().verifyCompleted(terminal, ACCOUNT)).toMatchObject({ accountId: ACCOUNT, proof: { atBats: Array(9).fill(expect.objectContaining({ outcome: 'K' })) } });
    for (const identity of [null, OTHER]) expect(() => rig().verifyCompleted(terminal, identity)).toThrow();
    expect(rig().verifyCompleted(await complete(null), ACCOUNT).accountId).toBeNull();
  });
  it('explicitly permits valid-token branching, and new starts have distinct unlinkable tags', async () => {
    const a = await start(), b = await start();
    const first = proofs.verify(a.progressionToken), second = proofs.verify(b.progressionToken);
    expect(first.attemptId).not.toBe(second.attemptId);
    expect(first.owner).not.toEqual(second.owner);
    expect(first.browserTag).not.toBe(second.browserTag);
    const branches = await Promise.all([
      rig().resolveAtBat({ progressionToken: a.progressionToken, giveUp: true }),
      rig().resolveAtBat({ progressionToken: a.progressionToken, submittedPlayerId: ANSWER }),
    ]);
    expect(branches.map(x => proofs.verify(x.progressionToken).atBats[0]?.outcome)).toEqual(['K', 'HR']);
  });
  it('verifies old binding tags across explicit signing-key rotation and keeps tokens bounded', async () => {
    const initial = await start();
    const rotated = createPrimaryDailyProofCodec('replacement-signing-secret-0123456789', [SECRET]);
    const resign = rotated.sign(rotated.verify(initial.progressionToken));
    expect(rotated.verifyCompletionOwner(resign, BROWSER, ACCOUNT)).toBe(ACCOUNT);
    let token = initial.progressionToken;
    for (let i = 0; i < 8; i++) token = (await rig().resolveAtBat({ progressionToken: token, giveUp: true })).progressionToken;
    const resumed = await rig().getHintBundle(token);
    expect(resumed.hintBundle.checkpoints.every(x => x.progressionToken.length <= 4096)).toBe(true);
    expect(gzipSync(JSON.stringify(resumed)).length).toBeLessThan(5120); // fixture budget, not a hosted latency benchmark
  });
  it('persists only a server-verified completed proof using a single canonical result identity', async () => {
    const commit = vi.fn<PrimaryDailyCompletionStore['commit']>(async () => ({ status: 'created', eligible: true }));
    const service = createPrimaryDailyCompletionService(rig(), { commit });
    const active = await start();
    await expect(service.submit(active.progressionToken, ACCOUNT)).rejects.toThrow();
    const final = await complete();
    await expect(service.submit(final, OTHER)).rejects.toThrow();
    expect(commit).not.toHaveBeenCalled();
    const result = await service.submit(final, ACCOUNT);
    expect(commit).toHaveBeenCalledTimes(1);
    const written = commit.mock.calls[0]![0];
    expect(written.accountId).toBe(ACCOUNT);
    expect(written.browserDigest).toBe(BROWSER);
    expect(written.completion.submissionId).toBe(result.submissionId);
    expect(written.atBats).toHaveLength(9);
    expect(written.atBats.every(row => row.attemptId === result.submissionId)).toBe(true);
    expect(written.completion.summary).toMatchObject({ points: 0, maximumPoints: 36 });
    expect(result).toMatchObject({ status: 'created', eligible: true });
  });
  it('rejects nonsealed and unreleased puzzles', () => {
    const unsealed = frozen(); delete unsealed.originalPrimarySealed;
    expect(() => rig({ puzzle: unsealed })).toThrow();
    expect(() => rig({ puzzle: { ...frozen(), status: 'draft' } })).toThrow();
  });
});
