import { describe, expect, it, vi } from 'vitest';
import {
  CLASSIC_DAILY_RULESET_VERSION, POINTS_V3_DAILY_RULESET_VERSION, POINTS_V4_DAILY_RULESET_VERSION,
  type DailyCompletedAtBat, type DailyCompletedResultRulesetVersion,
} from '@initial-baseball/shared';
import {
  createDailyCompletedResultClient, getDailyCompletedResultStorageKey,
} from './dailyCompletedResultClient';
import { rememberCompletedEdition, rememberOriginalPrimaryReplay, rememberCompletedGuestCustom, readBrowserCompletedGameHistory } from './browserCompletedGameHistory';
import { deliverSignedGameCompletion, retryPendingSignedGameCompletions, signedGameResultId } from './signedGameCompletionOutbox';
import { clearSavedDailyGame, getDailyStorageKey } from './dailyLocalStorage';
import { DEMO_DAILY_PUZZLE } from './mockDailyPuzzle';

const puzzle = DEMO_DAILY_PUZZLE;
const facts: DailyCompletedAtBat[] = Array.from({ length: 9 }, (_, i) => ({
  pitchNumber: i + 1, initials: 'P' + (i + 1), outcome: 'HR',
  hintsRevealed: 0, wrongGuesses: 0, resolution: 'correct',
}));
function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data, get length() { return data.size; },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => { data.set(key, value); }),
    removeItem: vi.fn((key: string) => { data.delete(key); }),
  };
}
function record(rulesetVersion: DailyCompletedResultRulesetVersion = POINTS_V4_DAILY_RULESET_VERSION, completedAtBats = facts) {
  return { version: 1, status: 'submitted', submission: {
    schemaVersion: 1, submissionId: 'first-completion', puzzleId: puzzle.id,
    puzzleDate: puzzle.puzzleDate, puzzleNumber: puzzle.puzzleNumber, rulesetVersion, completedAtBats,
  } };
}
function put(storage: ReturnType<typeof memoryStorage>, value = record()) {
  storage.setItem(getDailyCompletedResultStorageKey(value.submission), JSON.stringify(value));
}
function games(storage: ReturnType<typeof memoryStorage>) {
  const result = readBrowserCompletedGameHistory(storage);
  expect(result.status).toBe('ready');
  if (result.status !== 'ready') throw Error('History unavailable');
  return result;
}

describe('read-only completed game history', () => {
  it('uses stored ruleset maxima, not today’s scoring', () => {
    const storage = memoryStorage();
    put(storage, record(POINTS_V3_DAILY_RULESET_VERSION));
    put(storage, record(POINTS_V4_DAILY_RULESET_VERSION));
    expect(games(storage).games.map(g => [g.rulesetVersion, g.score, g.maximum]))
      .toEqual(expect.arrayContaining([
        [POINTS_V3_DAILY_RULESET_VERSION, 63, 63],
        [POINTS_V4_DAILY_RULESET_VERSION, 36, 36],
      ]));
  });

  it('replays Classic early completion as runs, not a points score', () => {
    const storage = memoryStorage();
    const strikeouts: DailyCompletedAtBat[] = facts.slice(0, 3).map(f => ({
      ...f, outcome: 'K', wrongGuesses: 3, resolution: 'strikeout',
    }));
    put(storage, record(CLASSIC_DAILY_RULESET_VERSION, strikeouts));
    expect(games(storage).games[0]).toMatchObject({
      mode: 'Classic', score: 0, maximum: null, totalAtBats: 9,
      atBats: expect.arrayContaining([expect.objectContaining({ outcome: 'K', score: 0 })]),
    });
  });

  it('preserves the first completion through replay and local-game reset', async () => {
    const storage = memoryStorage();
    const request = vi.fn().mockResolvedValue({ ok: true, status: 201 });
    const client = createDailyCompletedResultClient({
      storage, createSubmissionId: () => 'first-completion', submitRequest: request,
    });
    const input = { puzzle, rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION, completedAtBats: facts };
    await client.submitIfNeeded(input, { allowCreate: true });
    storage.setItem(getDailyStorageKey(puzzle.puzzleDate), 'temporary gameplay save');
    clearSavedDailyGame(puzzle, storage);
    await client.submitIfNeeded({ ...input, completedAtBats: [] }, { allowCreate: true });
    expect(games(storage).games[0]?.score).toBe(36);
    expect(games(storage).games[0]?.atBats).toHaveLength(9);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('keeps same-date Daily, Archive and Classic identities separate', () => {
    const storage = memoryStorage();
    put(storage);
    const archive = record(); archive.submission.puzzleId = 'archive-beta-v1-daily-1';
    put(storage, archive);
    put(storage, record(CLASSIC_DAILY_RULESET_VERSION));
    expect(games(storage).games.map(g => g.mode).sort()).toEqual(['Archive', 'Classic', 'Daily']);
    const wrongKey = getDailyCompletedResultStorageKey({ ...record().submission, puzzleId: 'another-puzzle' });
    storage.setItem(wrongKey, JSON.stringify(record()));
    expect(games(storage).games).toHaveLength(3);
    expect(games(storage).unreadableRecords).toBe(1);
  });

  it('does not infer variable length from truncated or overlong legacy facts', () => {
    for (const list of [facts.slice(0, 1), facts.slice(0, 8), [...facts, facts[0]!]]) {
      const storage = memoryStorage(); put(storage, record(POINTS_V4_DAILY_RULESET_VERSION, list));
      expect(games(storage)).toMatchObject({ games: [], unreadableRecords: 1 });
    }
  });

  it('rejects malformed JSON, unknown schema and inconsistent terminal facts without zero scores', () => {
    const storage = memoryStorage();
    const key = getDailyCompletedResultStorageKey(record().submission);
    for (const value of ['{', JSON.stringify({ ...record(), version: 2 }),
      JSON.stringify(record(POINTS_V4_DAILY_RULESET_VERSION, [{ ...facts[0]!, outcome: 'K' }, ...facts.slice(1)])),
      JSON.stringify(record(POINTS_V4_DAILY_RULESET_VERSION, [null as unknown as DailyCompletedAtBat]))]) {
      storage.setItem(key, value);
      expect(games(storage)).toMatchObject({ games: [], unreadableRecords: 1 });
    }
  });

  it('isolates malformed Unicode identity from valid neighboring results', () => {
    const storage = memoryStorage(); put(storage);
    const malformed = record();
    malformed.submission.puzzleId = String.fromCharCode(0xd800);
    storage.setItem('initial-baseball:daily-result-submission:v1:malformed', JSON.stringify(malformed));
    expect(games(storage)).toMatchObject({
      games: [expect.objectContaining({ score: 36 })], unreadableRecords: 1,
    });
  });

  it('whitelists recorded facts and performs no storage writes or network requests', () => {
    const storage = memoryStorage();
    const value = record();
    const contaminated = { ...value, secret: 'UNREVEALED ANSWER', submission: {
      ...value.submission, completedAtBats: facts.map(f => ({ ...f, answer: 'UNREVEALED ANSWER' })),
    } };
    storage.setItem(getDailyCompletedResultStorageKey(value.submission), JSON.stringify(contaminated));
    storage.setItem('initial-baseball:daily:other-game', 'unrelated save');
    storage.setItem('other-app-data', 'private');
    const before = [...storage.data];
    storage.setItem.mockClear(); storage.removeItem.mockClear();
    const result = readBrowserCompletedGameHistory(storage);
    expect(JSON.stringify(result)).not.toContain('UNREVEALED ANSWER');
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.removeItem).not.toHaveBeenCalled();
    expect([...storage.data]).toEqual(before);
  });

  it('remembers exact original-primary navigation without creating or changing results', () => {
    const storage = memoryStorage();
    const value = record();
    value.submission.puzzleDate = '2026-10-01';
    value.submission.puzzleId = 'daily-2026-10-01-editorial-12345678';
    rememberOriginalPrimaryReplay(storage, value.submission.puzzleDate, value.submission.puzzleId);
    expect(games(storage).games).toEqual([]);
    put(storage, value);
    const classic = record(CLASSIC_DAILY_RULESET_VERSION, facts.slice(0, 3).map(f => ({ ...f, outcome: 'K', wrongGuesses: 3, resolution: 'strikeout' })));
    classic.submission.puzzleDate = value.submission.puzzleDate; classic.submission.puzzleId = value.submission.puzzleId;
    put(storage, classic);
    const sibling = record(); sibling.submission.puzzleDate = value.submission.puzzleDate; sibling.submission.puzzleId = 'daily-2026-10-01-editorial-ffffffff';
    put(storage, sibling);
    expect(games(storage).games.filter(g => g.originalPrimaryReplay)).toEqual([expect.objectContaining({ puzzleId: value.submission.puzzleId, rulesetVersion: 'points-v4', score: 36 })]);
    expect(games(storage).unreadableRecords).toBe(0);
  });

  it('distinguishes missing and unavailable browser history', () => {
    expect(readBrowserCompletedGameHistory(null)).toEqual({ status: 'unavailable' });
    expect(games(memoryStorage())).toEqual({ status: 'ready', games: [], unreadableRecords: 0 });
    const unavailable = { get length(): number { throw Error('Denied'); }, key: () => null, getItem: () => null };
    expect(readBrowserCompletedGameHistory(unavailable)).toEqual({ status: 'unavailable' });
  });
});

it('keeps identical-roster editions separate from submissions and repairs history on reopen', () => {
  const storage = memoryStorage();
  put(storage);
  const save = (suffix: string, title: string, completedAtBats = facts) =>
    rememberCompletedEdition(storage, title, {
      puzzle: { ...puzzle, id: 'daily-ed-v1-54c90023-0284-48ab-97a3-0e04f6891d0' + suffix },
      rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION, completedAtBats,
    });
  save('1', 'First');
  save('2', 'Second');
  save('3', 'Incomplete', facts.slice(0, 8));
  save('1', 'First');
  expect(games(storage).games).toHaveLength(3);
  expect(games(storage).games.filter(g => g.editionTitle).map(g => g.editionTitle).sort()).toEqual(['First', 'Second']);
  const first = games(storage).games.find(g => g.editionTitle === 'First')!;
  expect(first.score).toBe(36);
  storage.setItem(first.key, '{');
  expect(games(storage).unreadableRecords).toBe(1);
  save('1', 'First');
  expect(games(storage).unreadableRecords).toBe(0);
  storage.setItem(first.key + '/wrong', storage.getItem(first.key)!);
  expect(games(storage).unreadableRecords).toBe(1);
});

it('uses the publication title contract for supplementary Unicode and rejects malformed history titles', () => {
  const storage = memoryStorage();
  const title = 'A'.repeat(58) + '⚾' + '🏆';
  // Two supplementary characters exercise the UTF-16/code-point distinction.
  const unicodeTitle = 'A'.repeat(58) + '🏆' + '😀';
  const input = {
    puzzle: { ...puzzle, id: 'daily-ed-v1-54c90023-0284-48ab-97a3-0e04f6891d04' },
    rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION, completedAtBats: facts,
  } as const;
  rememberCompletedEdition(storage, unicodeTitle, input);
  expect(games(storage).games[0]?.editionTitle).toBe(unicodeTitle);
  const key = games(storage).games[0]!.key;
  const row = JSON.parse(storage.getItem(key)!);
  for (const malformed of [unicodeTitle + 'A', '<bad>', '  noncanonical  ', 'AB']) {
    storage.setItem(key, JSON.stringify({ ...row, title: malformed }));
    expect(games(storage)).toMatchObject({ games: [], unreadableRecords: 1 });
  }
  rememberCompletedEdition(storage, title, input);
  expect(games(storage)).toMatchObject({ games: [{ editionTitle: title }], unreadableRecords: 0 });
  rememberCompletedEdition(storage, unicodeTitle, input);
  expect(games(storage)).toMatchObject({ games: [{ editionTitle: unicodeTitle }], unreadableRecords: 0 });
});

it('retains only the submitted anonymous comparison exclusion; never invents one for editions', () => {
  const storage = memoryStorage();
  put(storage);
  expect(games(storage).games[0]?.comparisonResultId).toBe('first-completion');
  const pending = { ...record(), status: 'pending' };
  put(storage, pending);
  expect(games(storage).games[0]?.comparisonResultId).toBeUndefined();
  rememberCompletedEdition(storage, 'Extra', {
    puzzle: { ...puzzle, id: 'daily-ed-v1-54c90023-0284-48ab-97a3-0e04f6891d01' },
    rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION, completedAtBats: facts,
  });
  expect(games(storage).games.find(g => g.editionTitle)?.comparisonResultId).toBeUndefined();
});

it('projects signed guest proofs and acknowledgements into device history without exposing account proofs or re-submitting legacy scores', async () => {
  const storage = memoryStorage();
  const identity = { puzzleId: 'daily-2026-12-23-editorial-abcdef12', puzzleDate: '2026-12-23', puzzleNumber: 240 };
  const attempt = '123e4567-e89b-42d3-a456-426614174099';
  function proof(owner: unknown, attemptId: string) {
    return 'primary-daily-signed-attempt-v1.' + Buffer.from(JSON.stringify({ ...identity,
      version: 1, rulesetVersion: 'points-v4', owner, attemptId, atBats: facts })).toString('base64url') + '.signature';
  }
  const guest = proof({ kind: 'guest' }, attempt);
  const account = proof({ kind: 'account', tag: 'a'.repeat(64) }, attempt.slice(0,-1)+'8');
  const offline = vi.fn<typeof fetch>(async () => { throw Error('offline'); });
  expect(await deliverSignedGameCompletion(guest, storage, offline, identity)).toBe('pending');
  expect(await deliverSignedGameCompletion(account, storage, offline, identity)).toBe('pending');
  expect(games(storage)).toMatchObject({ games: [{ ...identity, signedPrimary: true, submissionStatus: 'pending', score: 36 }], unreadableRecords: 0 });
  const acknowledge = vi.fn<typeof fetch>(async (_url, init) => {
    const token = JSON.parse(String(init?.body)).progressionToken;
    return Response.json({ status: 'existing', submissionId: signedGameResultId(token), eligible: true });
  });
  await retryPendingSignedGameCompletions(storage, acknowledge);
  expect(games(storage)).toMatchObject({ games: [{ ...identity, signedPrimary: true, submissionStatus: 'submitted',
    comparisonResultId: signedGameResultId(guest), populationAdmitted: true, originalPrimaryReplay: true }], unreadableRecords: 0 });
  expect(JSON.stringify(games(storage))).not.toContain(account);
  expect(JSON.stringify(games(storage))).not.toContain(guest);
  const privateGuest = proof({kind:'guest'},attempt.slice(0,-1)+'7');
  await deliverSignedGameCompletion(privateGuest,storage,vi.fn<typeof fetch>(async()=>Response.json({
    status:'created',submissionId:signedGameResultId(privateGuest),eligible:false})),identity);
  const privateRow = games(storage).games.find(row=>row.populationAdmitted===false);
  expect(privateRow?.submissionStatus).toBe('submitted');
  expect(privateRow?.comparisonResultId).toBeUndefined();
});
it('preserves exact variable-length Custom guest scorecard only as local display history',()=>{
  const storage=memoryStorage();
  const input={puzzleId:'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174099',
    title:'Favorite Mets',completedAt:'2026-12-23T12:00:00Z',strikeLimit:1 as const,facts:facts.slice(0,1)};
  rememberCompletedGuestCustom(storage,input);
  rememberCompletedGuestCustom(storage,{...input,title:'Replacement title'});
  expect(games(storage)).toMatchObject({games:[{mode:'Custom',puzzleId:input.puzzleId,customTitle:input.title,
    puzzleNumber:null,maximum:4,score:4,totalAtBats:1,submissionStatus:'submitted'}],unreadableRecords:0});
  expect(games(storage).games[0]?.comparisonResultId).toBeUndefined();
});
