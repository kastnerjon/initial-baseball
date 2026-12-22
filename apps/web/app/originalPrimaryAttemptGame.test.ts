import { describe, expect, it, vi } from 'vitest';
import type { CanonicalPlayerReveal } from '@initial-baseball/baseball-data/runtime';
import { DEFAULT_DAILY_HINT_CONFIG, DEFAULT_DAILY_STATS_HINT_CONFIG } from '@initial-baseball/shared';
import type { DailyRuntimePuzzle } from './dailyRuntimeContracts';
import { createDailyProgressionTokenCodec } from './dailyProgressionToken';
import { createOriginalPrimaryAttemptProofCodec } from './originalPrimaryAttemptProof';
import { createOriginalPrimaryAttemptGame, type OriginalPrimaryAttemptState, type OriginalPrimaryAttemptStore } from './originalPrimaryAttemptGame';
vi.mock('server-only', () => ({}));

const DATE = '2026-11-06';
const ID = 'daily-' + DATE + '-editorial-abcdef01';
const ATTEMPT = '3f3adba3-1405-4ffd-9cb9-082146a47814';
const ACCOUNT = 'acfa597c-c32a-4d52-8e33-7fa70127cc7f';
const OTHER_ACCOUNT = '907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
const START = '2026-11-06T12:00:00.000Z';
const SECRET = 'original-primary-test-secret-0123456789';
const ANSWER = 'ibp_ab000000000000000000';
const OTHER = 'ibp_cd000000000000000000';
const DIGEST = 'a'.repeat(64);
const proofs = createOriginalPrimaryAttemptProofCodec(SECRET);
const tokens = createDailyProgressionTokenCodec(SECRET);

function frozen(): DailyRuntimePuzzle {
  return { id: ID, puzzleDate: DATE, puzzleNumber: 194, status: 'scheduled', originalPrimarySealed: true,
    hintConfig: DEFAULT_DAILY_HINT_CONFIG, statsHintConfig: DEFAULT_DAILY_STATS_HINT_CONFIG,
    pitches: Array.from({ length: 9 }, (_, i) => ({ pitchNumber: i + 1,
      player: { playerId: ANSWER, fullName: 'Hidden Player', displayName: 'Hidden Player',
        initials: 'HP', kind: 'hitter' as const, primaryPosition: 'CF' },
      hints: { main_decade: i === 0 ? 'FIRST HINT' : 'FUTURE HINT', teams: 'NYM', position: 'CF', stats: '3 HR' },
    })) };
}

/** In-memory model of the store contract, NOT evidence of real SQL atomicity. */
function memory() {
  let row: OriginalPrimaryAttemptState | null = null;
  let finalWrites = 0;
  const reserve = vi.fn<OriginalPrimaryAttemptStore['reserve']>(async scope => {
    row ??= { attemptId: ATTEMPT, puzzleId: scope.puzzleId, puzzleDate: scope.puzzleDate,
      puzzleNumber: scope.puzzleNumber, browserKeyDigest: scope.browserKeyDigest, startedAt: START,
      token: null, revision: 0, terminalAtBats: [], status: 'active', accountBound: false,
      accountId: null, verifiedRevision: null };
    return row;
  });
  // Deliberately do not filter reads: the coordinator must reject foreign rows itself.
  const read = vi.fn<OriginalPrimaryAttemptStore['read']>(async () => row);
  const initialize = vi.fn<OriginalPrimaryAttemptStore['initialize']>(async input => {
    if (!row || row.attemptId !== input.attemptId) throw Error('missing');
    row = row.token ? row : { ...row, token: input.initialToken };
    return row;
  });
  const advance = vi.fn<OriginalPrimaryAttemptStore['advance']>(async input => {
    if (!row || row.attemptId !== input.attemptId || row.browserKeyDigest !== input.scope.browserKeyDigest
      || (row.accountId !== null && row.accountId !== input.scope.accountId)) throw Error('unauthorized');
    if (row.token === input.nextToken) return row;
    if (row.status !== 'active' || row.token !== input.expectedToken || row.revision !== input.expectedRevision)
      throw Error('conflict');
    const accountId = row.accountBound ? row.accountId : input.scope.accountId;
    const revision = row.revision + 1;
    if (input.completion) finalWrites++;
    row = { ...row, token: input.nextToken, revision, terminalAtBats: input.terminalAtBats,
      status: input.completion ? 'completed' : 'active', accountBound: row.accountBound || accountId !== null,
      accountId, verifiedRevision: accountId === null ? null : revision };
    return row;
  });
  return { reserve, read, initialize, advance, state: () => row, finalWrites: () => finalWrites,
    replace: (value: OriginalPrimaryAttemptState) => { row = value; } };
}
function rig(db = memory(), accountId: string | null = ACCOUNT, options: {
  puzzle?: DailyRuntimePuzzle; browserKeyDigest?: string; now?: Date;
} = {}) {
  const reveal = { playerId: ANSWER, displayName: 'Hidden Player', playerType: 'hitter',
    career: { primaryPosition: 'CF', firstSeason: 2000, lastSeason: 2001, teamIds: [],
      batting: null, pitching: null, advanced: null }, seasons: [] } as unknown as CanonicalPlayerReveal;
  return createOriginalPrimaryAttemptGame({ frozenPuzzle: options.puzzle ?? frozen(),
    browserKeyDigest: options.browserKeyDigest ?? DIGEST, verifiedAccountId: accountId,
    progressionTokens: tokens, secret: SECRET, now: () => options.now ?? new Date(START), store: db,
    resolveLegacyPlayerId: id => id, getCanonicalReveal: () => reveal });
}
describe('original Primary prospective ownership coordinator', () => {
  it('accepts prepared scheduled originals; bootstrap and local hints do not bind or advance', async () => {
    const db = memory(), game = rig(db);
    const boot = await game.getBootstrap(DATE);
    expect(boot.hintBundle.hints).toHaveLength(4);
    expect(boot.hintBundle.checkpoints).toHaveLength(4);
    expect(JSON.stringify(boot)).not.toContain(ANSWER);
    expect(JSON.stringify(boot)).not.toContain('FUTURE HINT');
    const hint = boot.hintBundle.checkpoints[1]!;
    expect((await game.getHintBundle(hint.progressionToken)).hintBundle.revealedCount).toBe(2);
    expect(db.advance).not.toHaveBeenCalled();
    expect(db.state()).toMatchObject({ revision: 0, accountId: null, accountBound: false });
    const wrong = await game.resolveAtBat({ progressionToken: hint.progressionToken, submittedPlayerId: OTHER });
    expect(tokens.verify(proofs.verify(wrong.progressionToken).progressionToken)).toMatchObject({ strikeCount: 1, revealCount: 2 });
    expect(db.state()).toMatchObject({ revision: 1, accountId: ACCOUNT, accountBound: true, verifiedRevision: 1 });
    expect(JSON.stringify(proofs.verify(wrong.progressionToken))).not.toContain(ACCOUNT);
  });

  it('denies an account switch, sign-out, or browser mismatch after a winning authenticated action', async () => {
    const db = memory(), game = rig(db);
    const boot = await game.getBootstrap(DATE);
    const request = await game.resolveAtBat({ progressionToken: boot.progressionToken, giveUp: true });
    for (const foreign of [rig(db, OTHER_ACCOUNT), rig(db, null), rig(db, ACCOUNT, { browserKeyDigest: 'b'.repeat(64) })]) {
      await expect(foreign.resolveAtBat({ progressionToken: request.progressionToken, giveUp: true })).rejects.toThrow();
      await expect(foreign.readScorecard()).rejects.toThrow();
    }
    expect(db.advance).toHaveBeenCalledTimes(1);
    expect(db.state()).toMatchObject({ revision: 1, accountId: ACCOUNT });
  });

  it('serializes conflicting actions, and retries the winner without another advance', async () => {
    const db = memory(), game = rig(db);
    const boot = await game.getBootstrap(DATE);
    const requests = [{ progressionToken: boot.progressionToken, giveUp: true },
      { progressionToken: boot.progressionToken, submittedPlayerId: ANSWER }];
    const results = await Promise.allSettled(requests.map(request => game.resolveAtBat(request)));
    const index = results.findIndex(r => r.status === 'fulfilled');
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(db.state()?.revision).toBe(1);
    const advances = db.advance.mock.calls.length;
    const winner = await game.resolveAtBat(requests[index]!);
    expect(winner.progressionToken).toBe(db.state()?.token);
    expect(db.advance).toHaveBeenCalledTimes(advances);
    expect(await game.readScorecard()).toMatchObject({ status: 'active', revision: 1,
      progressionToken: winner.progressionToken, hintBundle: { pitchNumber: 2 } });
  });

  it('never claims a completed guest game on a signed-in response-loss retry', async () => {
    const db = memory(), guest = rig(db, null);
    let token = (await guest.getBootstrap(DATE)).progressionToken;
    for (let i = 0; i < 8; i++) token = (await guest.resolveAtBat({ progressionToken: token, giveUp: true })).progressionToken;
    const last = { progressionToken: token, giveUp: true };
    const finished = await guest.resolveAtBat(last);
    expect(db.advance.mock.lastCall?.[0]).toMatchObject({
      completion: { submissionId: 'original-primary-' + ATTEMPT, summary: { points: 0 } },
    });
    expect(db.advance.mock.lastCall?.[0].atBats).toHaveLength(9);
    expect(await rig(db).resolveAtBat(last)).toEqual(finished);
    expect(db.finalWrites()).toBe(1);
    expect(db.state()).toMatchObject({ status: 'completed', revision: 9, accountBound: false, accountId: null });
    expect(db.advance).toHaveBeenCalledTimes(9);
  });

  it('binds a still-active guest game only on the next winning authenticated transition', async () => {
    const db = memory(), guest = rig(db, null);
    const first = await guest.getBootstrap(DATE);
    const next = await guest.resolveAtBat({ progressionToken: first.progressionToken, giveUp: true });
    expect(db.state()?.accountBound).toBe(false);
    const signedIn = rig(db);
    await signedIn.readScorecard();
    expect(db.state()?.accountBound).toBe(false);
    await signedIn.resolveAtBat({ progressionToken: next.progressionToken, giveUp: true });
    expect(db.state()).toMatchObject({ revision: 2, accountId: ACCOUNT, accountBound: true, verifiedRevision: 2 });
  });

  it('retains a deleted-owner tombstone instead of assigning a new account', async () => {
    const db = memory(), game = rig(db);
    const first = await game.getBootstrap(DATE);
    const next = await game.resolveAtBat({ progressionToken: first.progressionToken, giveUp: true });
    db.replace({ ...db.state()!, accountId: null, verifiedRevision: null });
    await rig(db, OTHER_ACCOUNT).resolveAtBat({ progressionToken: next.progressionToken, giveUp: true });
    expect(db.state()).toMatchObject({ revision: 2, accountId: null, accountBound: true, verifiedRevision: null });
  });

  it('fails closed for unsealed/draft/archived puzzles, other IDs, and historical new starts', async () => {
    const db = memory();
    const unsealed = frozen(); delete unsealed.originalPrimarySealed;
    for (const puzzle of [unsealed, { ...frozen(), status: 'draft' as const },
      { ...frozen(), status: 'archived' as const }]) expect(() => rig(db, ACCOUNT, { puzzle })).toThrow();
    const historical = rig(db, ACCOUNT, { now: new Date('2026-11-07T12:00:00.000Z') });
    await expect(historical.getBootstrap(DATE)).rejects.toThrow();
    expect(db.reserve).not.toHaveBeenCalled();
    const original = await rig(db).getBootstrap(DATE);
    const sibling = rig(db, ACCOUNT, { puzzle: { ...frozen(), id: 'daily-' + DATE + '-editorial-abcdef02' } });
    await expect(sibling.getHintBundle(original.progressionToken)).rejects.toThrow();
  });

  it('does not return a resolution when final persistence fails, then recovers exactly once', async () => {
    const db = memory(), game = rig(db);
    let token = (await game.getBootstrap(DATE)).progressionToken;
    for (let i = 0; i < 8; i++) token = (await game.resolveAtBat({ progressionToken: token, giveUp: true })).progressionToken;
    const last = { progressionToken: token, giveUp: true };
    db.advance.mockRejectedValueOnce(Error('write failed'));
    await expect(game.resolveAtBat(last)).rejects.toThrow();
    expect(db.state()?.revision).toBe(8);
    await game.resolveAtBat(last);
    expect(db.finalWrites()).toBe(1);
    expect(await game.readScorecard()).toMatchObject({ status: 'completed', revision: 9, summary: { points: 0 } });
    expect(db.state()).toMatchObject({ accountId: ACCOUNT, verifiedRevision: 9 });
  });
});
