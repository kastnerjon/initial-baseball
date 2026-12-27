import { describe, expect, it, vi } from 'vitest';
import type { CanonicalPlayerReveal } from '@initial-baseball/baseball-data/runtime';
import { DEFAULT_DAILY_HINT_CONFIG, DEFAULT_DAILY_STATS_HINT_CONFIG } from '@initial-baseball/shared';
import type { DailyRuntimePuzzle } from './dailyRuntimeContracts';
import { createDailyProgressionTokenCodec } from './dailyProgressionToken';
import { createPrimaryDailyProofCodec } from './primaryDailyAttemptProof';
import { createPrimaryDailyAccountCheckpointCodec } from './primaryDailyAccountCheckpoint';
import { createPrimaryDailyAccountCheckpointService, type PrimaryAccountCheckpoint, type PrimaryAccountCheckpointStore } from './primaryDailyAccountCheckpointService';
import { createPrimaryDailySignedRuntime } from './primaryDailySignedRuntime';
import { createOfficialDailyCompetitiveProofCodec } from './officialDailyCompetitiveProof';
import { gzipSync } from 'node:zlib';
import { signedGameResolutionTransport } from './useSignedGameCompletion';
import { deliverSignedGameCompletion, retryPendingSignedGameCompletions, signedGameResultId } from './signedGameCompletionOutbox';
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

/** Reproduce the Dec 23 missing-completion incident using synthetic puzzle
 * identity and the observed hint/strike/outcome sequence, not player answers.
 * Real runtime, transport, outbox and service; network/store are test doubles.
 */
it('freezes the eight-point terminal give-up before Results and recovers interrupted delivery exactly once', async () => {
  const game = rig({ currentVerifiedAccount: null });
  let token = (await game.start({ purpose: 'ranked', verifiedAccountId: null })).progressionToken;
  const sequence = [
    { hints: 3, wrong: 3, action: 'strikeout' },
    { hints: 4, wrong: 2, action: 'give_up' },
    { hints: 1, wrong: 0, action: 'correct' },
    { hints: 4, wrong: 2, action: 'give_up' },
    { hints: 2, wrong: 2, action: 'correct' },
    { hints: 2, wrong: 2, action: 'correct' },
    { hints: 3, wrong: 2, action: 'correct' },
    { hints: 4, wrong: 2, action: 'give_up' },
    { hints: 4, wrong: 1, action: 'give_up' },
  ] as const;
  const rows = new Map<string, string>();
  const storage = { get length() { return rows.size; }, key: (i: number) => [...rows.keys()][i] ?? null,
    getItem: (key: string) => rows.get(key) ?? null, setItem: (key: string, value: string) => { rows.set(key, value); } };
  const commit = vi.fn<PrimaryDailyCompletionStore['commit']>(async () => ({ status: 'created', eligible: true }));
  const service = createPrimaryDailyCompletionService(game, { commit });
  let releaseOffline!: (r: Response) => void;
  const offline = new Promise<Response>(resolve => { releaseOffline = resolve; });
  let sends = 0;
  const post = vi.fn<typeof fetch>(async (url, init) => {
    const body = JSON.parse(String(init?.body));
    if (String(url) === '/api/daily/resolve') return Response.json(await game.resolveAtBat(body));
    expect(String(url)).toBe('/api/daily/signed-completion');
    expect(rows.size).toBe(1); // freeze before first network request
    if (++sends === 1) return offline;
    return Response.json(await service.submit(body.progressionToken, null));
  });
  try {
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('fetch', post);
    const transport = signedGameResolutionTransport(null, { puzzleId: ID, puzzleDate: DATE, puzzleNumber: 240 }, null);
    for (const [i, item] of sequence.entries()) {
      const { hintBundle } = await game.getHintBundle(token);
      token = hintBundle.checkpoints.find(point => point.revealedCount === item.hints)!.progressionToken;
      for (let j = 0; j < item.wrong; j++) {
        token = (await game.resolveAtBat({ progressionToken: token, submittedPlayerId: WRONG })).progressionToken;
      }
      if (item.action === 'strikeout') continue;
      const action = item.action === 'correct' ? { submittedPlayerId: ANSWER } : { giveUp: true };
      const response = i === 8
        ? await transport.postJson(transport.path, { progressionToken: token, ...action })
        : await game.resolveAtBat({ progressionToken: token, ...action });
      token = response.progressionToken;
      if (i === 8) expect(response.hintBundle).toBeNull();
    }
    expect(sends).toBe(1);
    expect(commit).not.toHaveBeenCalled();
    expect(JSON.parse(rows.values().next().value!).token).toBe(token);
    // No mounted Results component, no View Results click. First attempt fails.
    const pending = deliverSignedGameCompletion(token, storage, post);
    releaseOffline(Response.json({}, { status: 503 }));
    expect(await pending).toBe('pending');
    // Recover from the durable outbox, independent of mutable game state.
    await retryPendingSignedGameCompletions(storage, post);
    expect(commit).toHaveBeenCalledTimes(1);
    const saved = commit.mock.calls[0]![0];
    expect(saved.atBats.map(row => row.awardedPoints)).toEqual([0, 0, 3, 0, 2, 2, 1, 0, 0]);
    expect(saved.completion.summary).toMatchObject({ points: 8, completed: true, atBatsCompleted: 9 });
    expect(saved.completion.submissionId).toBe(signedGameResultId(token));
    expect(saved.atBats[8]!.atBat).toMatchObject({ resolution: 'give_up', hintsRevealed: 4, wrongGuesses: 1 });
    await retryPendingSignedGameCompletions(storage, post);
    expect(sends).toBe(2);
    expect(commit).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); }
});


describe('canonical Primary account checkpoint adapter (unmounted)', () => {
  const codec = createPrimaryDailyAccountCheckpointCodec(SECRET);
  const secondBrowser = 'b'.repeat(64);
  function key(token: string) {
    const proof = proofs.verify(token);
    return { verifiedAccountId: ACCOUNT, attemptId: proof.attemptId,
      puzzleId: proof.puzzleId, purpose: proof.purpose };
  }
  it('resumes the same exact account attempt on another browser with its actual saved facts', async () => {
    const boot = await start();
    const first = await rig().resolveAtBat({ progressionToken: boot.hintBundle.checkpoints[1]!.progressionToken,
      submittedPlayerId: ANSWER });
    const identity = key(first.progressionToken);
    const resumed = codec.resume(first.progressionToken, identity, secondBrowser);
    expect(proofs.verify(resumed)).toEqual({ ...proofs.verify(first.progressionToken),
      browserTag: proofs.verify(resumed).browserTag });
    expect(proofs.verify(resumed).browserTag).not.toBe(proofs.verify(first.progressionToken).browserTag);
    expect(() => proofs.verifyProgression(resumed, BROWSER, ACCOUNT)).toThrow();
    const second = rig({ browserDigest: secondBrowser, currentVerifiedAccount: ACCOUNT });
    const bundle = await second.getHintBundle(resumed);
    expect(bundle.hintBundle.pitchNumber).toBe(2);
    expect(bundle.hintBundle.hints).toHaveLength(4);
    const localHint = bundle.hintBundle.checkpoints[1]!.progressionToken;
    expect(() => codec.assertCanAdvance(first.progressionToken, localHint, identity, secondBrowser)).not.toThrow();
    const next = await second.resolveAtBat({ progressionToken: localHint, submittedPlayerId: WRONG });
    expect(proofs.verify(next.progressionToken).atBats).toEqual(proofs.verify(first.progressionToken).atBats);
    expect(() => codec.assertCanAdvance(next.progressionToken, resumed, identity, secondBrowser)).toThrow();
    expect(() => codec.assertCanAdvance(next.progressionToken, first.progressionToken, identity, BROWSER)).toThrow();
  });
  it('rejects another account, another exact puzzle, attempt, purpose, guest, and terminal rebind', async () => {
    const active = (await start()).progressionToken;
    const identity = key(active);
    const otherAttempt = (await start()).progressionToken;
    for (const changed of [
      { ...identity, verifiedAccountId: OTHER },
      { ...identity, puzzleId: ID.replace('abcdef01', 'abcdef02') },
      { ...identity, attemptId: proofs.verify(otherAttempt).attemptId },
      { ...identity, purpose: 'practice' as const },
    ]) expect(() => codec.resume(active, changed, secondBrowser)).toThrow();
    const guest = (await start(null)).progressionToken;
    expect(() => codec.resume(guest, key(guest), secondBrowser)).toThrow();
    const terminal = await complete();
    expect(() => codec.resume(terminal, key(terminal), secondBrowser)).toThrow();
    expect(() => codec.assertCanAdvance(terminal, terminal, key(terminal), BROWSER)).toThrow();
    expect(() => codec.resume(active + 'x', identity, secondBrowser)).toThrow();
    expect(() => codec.resume(active, identity, 'invalid')).toThrow();
  });
  it('rejects valid alternative signed histories and lowering acknowledged hint depth', async () => {
    const boot = await start();
    const identity = key(boot.progressionToken);
    const [left, right] = await Promise.all([
      rig().resolveAtBat({ progressionToken: boot.progressionToken, submittedPlayerId: ANSWER }),
      rig().resolveAtBat({ progressionToken: boot.hintBundle.checkpoints[1]!.progressionToken, submittedPlayerId: ANSWER }),
    ]);
    expect(() => codec.assertCanAdvance(left.progressionToken, right.progressionToken, identity, BROWSER)).toThrow();
    const deeper = left.hintBundle!.checkpoints[1]!.progressionToken;
    expect(() => codec.assertCanAdvance(deeper, left.progressionToken, identity, BROWSER)).toThrow();
    expect(() => codec.assertCanAdvance(left.progressionToken, deeper, identity, BROWSER)).not.toThrow();
    expect(() => codec.assertCanAdvance(left.progressionToken, deeper, identity, secondBrowser)).toThrow();
  });
  it('verifies retained signing keys while rebinding only the stored account checkpoint', async () => {
    const active = (await start()).progressionToken;
    const identity = key(active);
    const rotatedSecret = 'replacement-signing-secret-0123456789';
    const rotated = createPrimaryDailyAccountCheckpointCodec(rotatedSecret, [SECRET]);
    const newProof = rotated.resume(active, identity, secondBrowser);
    const rotatedProofs = createPrimaryDailyProofCodec(rotatedSecret, [SECRET]);
    expect(rotatedProofs.verifyProgression(newProof, secondBrowser, ACCOUNT).attemptId).toBe(identity.attemptId);
    expect(() => rotated.assertCanAdvance(active, newProof, identity, secondBrowser)).not.toThrow();
  });
});


describe('durable Primary account checkpoint coordinator (unmounted)', () => {
  const scope = { verifiedAccountId: ACCOUNT, puzzleId: ID, purpose: 'ranked' as const };
  const secondBrowser = 'b'.repeat(64);
  function setup() {
    let clock=NOW.getTime();
    let row: PrimaryAccountCheckpoint | null = null;
    const store: PrimaryAccountCheckpointStore = {
      async read(requested) {
        return row && requested.verifiedAccountId === row.key.verifiedAccountId
          && requested.puzzleId === row.key.puzzleId && requested.purpose === row.key.purpose ? row : null;
      },
      async advance(write) {
        if ((row?.revision ?? 0) !== write.expectedRevision
          || (row?.progressionToken ?? null) !== write.expectedToken
          || (row && row.key.attemptId !== write.key.attemptId)
          || row?.terminalBrowserDigest) return { kind: 'conflict' };
        const revision = write.expectedRevision + 1;
        row = { key: write.key, startedAt: write.startedAt, revision,
          progressionToken: write.nextToken,
          terminalAtBats: write.terminalAtBats?.map(fact => Object.fromEntries(
            Object.entries(fact).reverse())) ?? null, // PostgreSQL jsonb key order
          terminalBrowserDigest: write.terminalBrowserDigest };
        return { kind: 'committed', revision };
      },
    };
    return { store, service: createPrimaryDailyAccountCheckpointService(SECRET, store, [],()=>clock),
      saved: () => row, setClock:(value:number)=>{clock=value;} };
  }
  async function initialToken() {
    return proofs.verify((await start()).progressionToken).progressionToken;
  }
  it('starts reading the verified checkpoint while the frozen puzzle is loading', async () => {
    const { store, saved } = setup();
    const initial = await initialToken();
    let readStarted = false;
    const service = createPrimaryDailyAccountCheckpointService(SECRET, {
      ...store,
      read(scope) {
        readStarted = true;
        return store.read(scope);
      },
    }, [], () => NOW.getTime());
    let finishLoad!: (value: ReturnType<typeof rig>) => void;
    const runtime = new Promise<ReturnType<typeof rig>>(resolve => { finishLoad = resolve; });
    const action = service.resolve(scope, BROWSER, { progressionToken: initial, giveUp: true }, runtime);
    expect(readStarted).toBe(true);
    expect(saved()).toBeNull();
    finishLoad(rig({ currentVerifiedAccount: ACCOUNT }));
    expect((await action).kind).toBe('committed');
    expect(saved()?.revision).toBe(1);
  });
  it('returns only the winning response for simultaneous first admission and competing device guesses', async () => {
    const { service, saved } = setup();
    const first = rig({ currentVerifiedAccount: ACCOUNT });
    const second = rig({ browserDigest: secondBrowser, currentVerifiedAccount: ACCOUNT });
    const initial = await initialToken();
    const starts = await Promise.all([
      service.resolve(scope, BROWSER, { progressionToken: initial, giveUp: true }, first),
      service.resolve(scope, secondBrowser, { progressionToken: initial, submittedPlayerId: ANSWER }, second),
    ]);
    expect(starts.map(x => x.kind).sort()).toEqual(['committed','conflict']);
    expect(saved()?.revision).toBe(1);
    const a = await service.resume(scope, BROWSER, first);
    const b = await service.resume(scope, secondBrowser, second);
    if (a.kind !== 'active' || b.kind !== 'active') throw new Error('Missing active attempt');
    expect(a.attemptId).toBe(b.attemptId);
    expect(a.completedAtBats).toEqual(b.completedAtBats);
    expect(a.hintBundle.pitchNumber).toBe(2);
    expect(a.resolvedNames).toEqual(['Hidden Player']);
    expect(proofs.verify(b.progressionToken).checkpointed).toBe(true);
    expect(await setup().service.resolve(scope, secondBrowser, { progressionToken:b.progressionToken,giveUp:true },second))
      .toEqual({kind:'conflict'});
    const deeper = b.hintBundle.checkpoints[1]!.progressionToken;
    const branches = await Promise.all([
      service.resolve(scope, BROWSER, { progressionToken: a.progressionToken, giveUp: true }, first),
      service.resolve(scope, secondBrowser, { progressionToken: deeper, submittedPlayerId: ANSWER }, second),
    ]);
    expect(branches.map(x => x.kind).sort()).toEqual(['committed','conflict']);
    expect(saved()?.revision).toBe(2);
    expect((await service.resolve(scope, BROWSER, { progressionToken: a.progressionToken, giveUp: true }, first)).kind).toBe('conflict');
    expect((await service.resolve(scope, BROWSER, { progressionToken: initial, giveUp: true }, first)).kind).toBe('conflict');
    expect((await service.resume({ ...scope, verifiedAccountId: OTHER }, secondBrowser, second)).kind).toBe('missing');
  });
  it('retains exact terminal proof for private receipt recovery after a lost response or device switch', async () => {
    const { service, saved } = setup();
    const first = rig({ currentVerifiedAccount: ACCOUNT });
    const second = rig({ browserDigest: secondBrowser, currentVerifiedAccount: ACCOUNT });
    let next = await service.resolve(scope, BROWSER, { progressionToken: await initialToken(), giveUp: true }, first);
    expect(next.kind).toBe('committed');
    for (let i=1;i<9;i++) {
      const resumed = await service.resume(scope, secondBrowser, second);
      if (resumed.kind !== 'active') throw new Error('Missing active attempt');
      next = await service.resolve(scope, secondBrowser, { progressionToken: resumed.progressionToken, giveUp: true }, second);
      expect(next.kind).toBe('committed');
    }
    expect(saved()?.revision).toBe(9);
    expect(await service.resume(scope, BROWSER, first)).toEqual({ kind: 'terminal' });
    const terminal = await service.readTerminalForCompletion(scope);
    expect(terminal?.browserDigest).toBe(secondBrowser);
    expect(terminal?.attemptId).toBe(saved()?.key.attemptId);
    expect(second.verifyCompleted(terminal!.progressionToken, ACCOUNT).proof.atBats).toHaveLength(9);
    expect(await service.readTerminalForCompletion({ ...scope, verifiedAccountId: OTHER })).toBeNull();
    expect((await service.resolve(scope, BROWSER, { progressionToken: await initialToken(), giveUp: true }, first)).kind).toBe('completed');
  });
  it('keeps expired active state reserved without promising play, and retains terminal receipt recovery',async()=>{
    const {service,saved,setClock}=setup();const runtime=rig({currentVerifiedAccount:ACCOUNT});
    const initial=await initialToken();
    expect((await service.resolve(scope,BROWSER,{progressionToken:initial,giveUp:true},runtime)).kind).toBe('committed');
    setClock(NOW.getTime()+30*86400000);
    expect((await service.status(scope))?.kind).toBe('active');
    setClock(NOW.getTime()+30*86400000+1);
    expect((await service.status(scope))?.kind).toBe('expired');
    expect(await service.resume(scope,BROWSER,runtime)).toEqual({kind:'expired'});
    expect(await service.resolve(scope,BROWSER,{progressionToken:saved()!.progressionToken,giveUp:true},runtime)).toEqual({kind:'expired'});
    expect(await service.resolve(scope,BROWSER,{progressionToken:initial,giveUp:true},runtime)).toEqual({kind:'expired'});
    expect(saved()?.revision).toBe(1);
    setClock(NOW.getTime());
    for(let i=1;i<9;i++) expect((await service.resolve(scope,BROWSER,{progressionToken:saved()!.progressionToken,giveUp:true},runtime)).kind).toBe('committed');
    setClock(NOW.getTime()+31*86400000);
    expect((await service.status(scope))?.kind).toBe('terminal');
    expect(await service.resume(scope,BROWSER,runtime)).toEqual({kind:'terminal'});
    expect((await service.readTerminalForCompletion(scope))?.progressionToken).toBe(saved()!.progressionToken);
  });
  it('pauses new admission without losing an existing checkpoint or legacy game',async()=>{
    const {service,saved}=setup();
    const runtime=rig({currentVerifiedAccount:ACCOUNT});
    const input={progressionToken:await initialToken(),giveUp:true as const};
    expect(await service.resolve(scope,BROWSER,input,runtime,true)).toEqual({kind:'paused'});
    expect(saved()).toBeNull();
    const legacy=(await start()).progressionToken;
    expect(await service.resolve(scope,BROWSER,{progressionToken:legacy,giveUp:true},runtime,true)).toEqual({kind:'legacy'});
    expect((await service.resolve(scope,BROWSER,input,runtime)).kind).toBe('committed');
    const second=rig({browserDigest:secondBrowser,currentVerifiedAccount:ACCOUNT});
    const resumed=await service.resume(scope,secondBrowser,second);
    if(resumed.kind!=='active')throw new Error('Expected canonical resume');
    expect((await service.resolve(scope,secondBrowser,{progressionToken:resumed.progressionToken,giveUp:true},second,true)).kind).toBe('committed');
    expect(saved()?.revision).toBe(2);
    expect(await service.resolve(scope,BROWSER,input,runtime,true)).toEqual({kind:'conflict'});
  });
  it('never adopts uncheckpointed legacy progress or treats a database failure as a missing game', async () => {
    const { service } = setup();
    const runtime = rig({ currentVerifiedAccount: ACCOUNT });
    const old = await start();
    expect(await service.resolve(scope, BROWSER, { progressionToken: old.progressionToken, giveUp: true }, runtime))
      .toEqual({ kind: 'legacy' });
    const unavailable = createPrimaryDailyAccountCheckpointService(SECRET, {
      read: async () => { throw new Error('db unavailable'); }, advance: vi.fn(),
    });
    await expect(unavailable.resolve(scope, BROWSER, { progressionToken: await initialToken(), giveUp: true }, runtime)).rejects.toThrow('db unavailable');
  });
});
