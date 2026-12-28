import {
  captureOriginalPrimary, matchesOriginalPrimaryEvidence, restoreOriginalPrimary,
} from './serverOriginalPrimarySnapshot';

import { baseballPlayers, dailyEligiblePlayers } from '@initial-baseball/baseball-data';
import { validateDailyAtBatResult } from '@initial-baseball/engine';
import {
  DAILY_AT_BAT_RESULT_SCHEMA_VERSION,
  POINTS_V3_DAILY_RULESET_VERSION,
} from '@initial-baseball/shared';
import {
  archiveDailyPuzzle,
  createDailyPuzzleDraft,
  createEditorialDailyPuzzleId,
  getDailyPuzzleNumber,
  publishDailyPuzzle,
  scheduleDailyPuzzle,
  type DailyPuzzleEditorialRecord,
} from '@initial-baseball/daily';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('./serverCanonicalData', () => {
  const resolveCanonicalPlayerId = (id: string) => id === 'unmapped' ? null : `canonical:${id}`;
  return { resolveCanonicalPlayerId, createDailyPlayerIdResolver: () => resolveCanonicalPlayerId };
});
vi.mock('@initial-baseball/baseball-data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@initial-baseball/baseball-data')>();
  const template = actual.dailyEligiblePlayers.find(player => player.careerStats !== null)!;
  const automatic = Array.from({ length: 9 }, (_, index) => ({
    ...template, id: `automatic-${index}`, fullName: `Automatic Player ${index}`,
    displayName: `Automatic Player ${index}`,
  }));
  const manual = {
    ...template, id: 'manual-only', fullName: 'Manual Player', displayName: 'Manual Player',
    dailyEligible: false, dailyEligibilityTier: 'none' as const,
  };
  const suffix = {
    ...manual, id: 'suffix', fullName: 'Ken Griffey Jr.', displayName: 'Ken Griffey Jr.',
  };
  return {
    ...actual,
    dailyEligiblePlayers: automatic,
    baseballPlayers: [
      ...automatic, manual, suffix,
      { ...manual, id: 'unavailable', careerStats: null },
      { ...manual, id: 'unmapped' },
    ],
  };
});

import { createPublicDailyPuzzleSource, deferDailyFallback } from './publicDailyPuzzleSource';

const date = '2026-07-24';
const actor = { actorId: 'test-editor', occurredAt: '2026-07-23T12:00:00.000Z' };
const ids = ['canonical:manual-only', ...dailyEligiblePlayers.slice(0, 8).map(p => `canonical:${p.id}`)];
const draft = createDailyPuzzleDraft({
  id: `daily-${date}-v1`, puzzleDate: date, puzzleNumber: 89,
  selections: ids.map((canonicalPlayerId, index) => ({ slot: index + 1, canonicalPlayerId, source: 'manual' })),
  ...actor,
});
const scheduled = scheduleDailyPuzzle(draft, actor);
const published = publishDailyPuzzle(scheduled, actor);

function buildSource(record: DailyPuzzleEditorialRecord | null, withoutRepository = false) {
  const selectDeterministicPlayers = vi.fn(() => dailyEligiblePlayers.map(player => ({
    player, canonicalPlayerId: `canonical:${player.id}`,
  })));
  return {
    selectDeterministicPlayers,
    source: createPublicDailyPuzzleSource({
      repository: withoutRepository ? null : { getByDate: async () => record },
      selectDeterministicPlayers,
    }),
  };
}

describe('public Daily puzzle source editorial candidates', () => {
  it('constructs the deterministic selector only on fallback and reuses it across dates', async () => {
    const { selectDeterministicPlayers } = buildSource(null);
    const build = vi.fn(() => selectDeterministicPlayers);
    const select = deferDailyFallback(build);
    const source = createPublicDailyPuzzleSource({
      repository: { getByDate: async () => published }, selectDeterministicPlayers: select,
    });
    expect((await source(date)).id).toBe(createEditorialDailyPuzzleId(date, ids));
    expect(build).not.toHaveBeenCalled();
    select(date);
    select('2026-07-25');
    expect(build).toHaveBeenCalledOnce();
    expect(selectDeterministicPlayers).toHaveBeenLastCalledWith('2026-07-25');
  });

  it.each([scheduled, published])('loads exact ordered manual selections for $status', async (record) => {
    const { source, selectDeterministicPlayers } = buildSource(record);
    const puzzle = await source(date);
    expect(puzzle.id).toBe(createEditorialDailyPuzzleId(date, ids));
    expect(puzzle.puzzleNumber).toBe(89);
    expect(puzzle.status).toBe(record.status);
    expect(puzzle.pitches.map(p => p.player.playerId)).toEqual(ids);
    expect(puzzle.pitches.map(p => p.pitchNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(puzzle.pitches[0]?.player.displayName).toBe('Manual Player');
    expect(Object.keys(puzzle.pitches[0]!.hints).sort()).toEqual(['main_decade', 'position', 'stats', 'teams']);
    expect(selectDeterministicPlayers).not.toHaveBeenCalled();
    expect(dailyEligiblePlayers.some(p => p.id === 'manual-only')).toBe(false);
    expect(baseballPlayers.some(p => p.id === 'manual-only')).toBe(true);
  });

  it.each(['unavailable', 'unmapped', 'unknown'])('rejects %s instead of substituting an answer', async (id) => {
    const record = { ...scheduled, selections: scheduled.selections.map((s, index) => (
      index === 0 ? { ...s, canonicalPlayerId: `canonical:${id}` } : s
    )) };
    const { source, selectDeterministicPlayers } = buildSource(record);
    await expect(source(date)).rejects.toThrow('references unavailable canonical player');
    expect(selectDeterministicPlayers).not.toHaveBeenCalled();
  });

  it.each([null, draft])('retains deterministic fallback for absent/draft records', async (record) => {
    const { source, selectDeterministicPlayers } = buildSource(record);
    const puzzle = await source(date);
    expect(selectDeterministicPlayers).toHaveBeenCalledWith(date);
    expect(puzzle.pitches.map(p => p.player.playerId)).toEqual(dailyEligiblePlayers.map(p => `canonical:${p.id}`));
  });

  it('retains fallback without a configured repository', async () => {
    const { source, selectDeterministicPlayers } = buildSource(null, true);
    await source(date);
    expect(selectDeterministicPlayers).toHaveBeenCalledWith(date);
  });

  it('does not replace archived answers with generated players', async () => {
    const { source, selectDeterministicPlayers } = buildSource(archiveDailyPuzzle(published, actor));
    await expect(source(date)).rejects.toThrow('archived');
    expect(selectDeterministicPlayers).not.toHaveBeenCalled();
  });

  it.each([
    ['2026-09-27', 'KGJ'],
    ['2026-09-28', 'KG'],
  ])('keeps editorial and fallback initials for %s in their own date version', async (puzzleDate, initials) => {
    const selectedIds = ['canonical:suffix', ...ids.slice(1)];
    const draftForDate = createDailyPuzzleDraft({
      id: `daily-${puzzleDate}-v1`, puzzleDate, puzzleNumber: getDailyPuzzleNumber(puzzleDate),
      selections: selectedIds.map((canonicalPlayerId, index) => ({
        slot: index + 1, canonicalPlayerId, source: 'manual',
      })),
      ...actor,
    });
    const editorial = createPublicDailyPuzzleSource({
      repository: { getByDate: async () => scheduleDailyPuzzle(draftForDate, actor) },
      selectDeterministicPlayers: () => { throw new Error('Unexpected fallback'); },
    });
    const fallback = createPublicDailyPuzzleSource({
      repository: null,
      selectDeterministicPlayers: () => [
        { player: baseballPlayers.find(p => p.id === 'suffix')!, canonicalPlayerId: 'canonical:suffix' },
        ...dailyEligiblePlayers.slice(0, 8).map(player => ({
          player, canonicalPlayerId: `canonical:${player.id}`,
        })),
      ],
    });

    const persistedPuzzle = await editorial(puzzleDate);
    expect(persistedPuzzle.pitches[0]?.player.initials).toBe(initials);
    expect((await fallback(puzzleDate)).pitches[0]?.player.initials).toBe(initials);
    if (puzzleDate === '2026-09-27') {
      expect(validateDailyAtBatResult({
        puzzle: {
          ...persistedPuzzle,
          pitches: persistedPuzzle.pitches.map(pitch => ({
            pitchNumber: pitch.pitchNumber, initials: pitch.player.initials,
          })),
        },
        rulesetVersion: POINTS_V3_DAILY_RULESET_VERSION,
        submission: {
          schemaVersion: DAILY_AT_BAT_RESULT_SCHEMA_VERSION,
          attemptId: 'historical-suffix-result',
          puzzleId: persistedPuzzle.id,
          puzzleDate: persistedPuzzle.puzzleDate,
          puzzleNumber: persistedPuzzle.puzzleNumber,
          rulesetVersion: POINTS_V3_DAILY_RULESET_VERSION,
          atBat: {
            pitchNumber: 1, initials: 'KGJ', outcome: 'K',
            hintsRevealed: 0, wrongGuesses: 0, resolution: 'give_up',
          },
        },
      }).ok).toBe(true);
    }
  });
});

describe('original primary evidence', () => {
  it('round trips the live identity and clues and rejects changed Teams even with identical order', async () => {
    const puzzle = await buildSource(published).source(date);
    const row = captureOriginalPrimary(puzzle, 'points-v4');
    const { clueSnapshot, ...cohort } = row;
    expect(restoreOriginalPrimary(row, cohort)).toEqual(puzzle);
    expect(matchesOriginalPrimaryEvidence(row, cohort, puzzle)).toBe(true);
    puzzle.pitches[0]!.hints.teams = 'changed';
    expect(matchesOriginalPrimaryEvidence(row, cohort, puzzle)).toBe(false);
    expect(restoreOriginalPrimary(row, cohort).pitches[0]!.hints.teams).not.toBe('changed');
    expect(clueSnapshot.pitches).toHaveLength(9);
  });
  it('refuses other same-date IDs, beta, rule drift and malformed clues without leaking values', async () => {
    const puzzle = await buildSource(scheduled).source(date);
    const row = captureOriginalPrimary(puzzle, 'points-v4');
    const { clueSnapshot, ...cohort } = row;
    for (const change of [{ puzzleId: 'archive-beta-v1' }, { puzzleId: puzzle.id + '1' },
      { puzzleNumber: 1 }, { rulesetVersion: 'points-v3' }, { puzzleDate: '2026-07-25' }]) {
      expect(() => restoreOriginalPrimary(row, { ...cohort, ...change })).toThrow('could not be verified');
      expect(matchesOriginalPrimaryEvidence(row, { ...cohort, ...change }, puzzle)).toBe(false);
    }
    const bad = structuredClone(clueSnapshot);
    Object.assign(bad.pitches[0]!, { canonicalPlayerId: 'secret' });
    expect(() => restoreOriginalPrimary({ ...row, clueSnapshot: bad }, cohort))
      .toThrow(/^Original Daily snapshot could not be verified\.$/);
  });
});

describe('private forward primary writer', () => {
  function buildStore() {
    let saved: Record<string, unknown> | null = null;
    let failRead = false;
    let loseReply = false;
    let denyInsert = false;
    let attempts = 0;
    const table = {
      select: () => ({ eq: (_column: string, _date: string) => ({ maybeSingle: async () => {
        if (failRead) throw new Error('secret');
        return { data: structuredClone(saved), error: null };
      } }) }),
      insert: (row: Record<string, unknown>) => ({ select: () => ({ single: async () => {
        attempts++;
        if (denyInsert || saved) return { data: null, error: { code: '22023' } };
        saved = { ...structuredClone(row), issued_at: '2026-07-24T06:59:59Z' };
        if (loseReply) throw new Error('secret');
        return { data: structuredClone(saved), error: null };
      } }) }),
    };
    return {
      client: { from: () => table } as unknown as Parameters<
        typeof import('./serverOriginalPrimaryStore').storeOriginalPrimary>[0],
      attempts: () => attempts,
      deny: () => { denyInsert = true; },
      lose: () => { loseReply = true; },
      fail: () => { failRead = true; },
      corrupt: (fields: Record<string, unknown>) => { saved = { ...saved, ...fields }; },
    };
  }

  it('reads the original receipt before the insert guard and rejects a changed revision or clues', async () => {
    const { readOriginalPrimary, storeOriginalPrimary } = await import('./serverOriginalPrimaryStore');
    const puzzle = await buildSource(scheduled).source(date);
    const db = buildStore();
    expect(await readOriginalPrimary(db.client, date)).toBeNull();
    const issue = () => storeOriginalPrimary(db.client, puzzle, 'points-v4', 1);
    expect(await issue()).toBe('created');
    const stored = await readOriginalPrimary(db.client, date);
    expect(stored).toMatchObject({ ...captureOriginalPrimary(puzzle, 'points-v4'), editorialRevision: 1 });
    // The original insert would now be denied (midnight or changed editorial revision).
    db.deny();
    expect(await issue()).toBe('existing');
    expect(await storeOriginalPrimary(db.client, puzzle, 'points-v4', 2)).toBe('conflict');
    puzzle.pitches[0]!.hints.teams = 'different';
    expect(await issue()).toBe('conflict');
    expect(db.attempts()).toBe(1);
    expect(await readOriginalPrimary(db.client, date)).toEqual(stored);
  });

  it('reconciles a committed but lost response without a second insert', async () => {
    const { storeOriginalPrimary } = await import('./serverOriginalPrimaryStore');
    const db = buildStore();
    const puzzle = await buildSource(scheduled).source(date);
    db.lose();
    expect(await storeOriginalPrimary(db.client, puzzle, 'points-v4', 1)).toBe('existing');
    expect(db.attempts()).toBe(1);
  });

  it('fails closed on an absent receipt after rejection or an unavailable pre-read', async () => {
    const { storeOriginalPrimary } = await import('./serverOriginalPrimaryStore');
    const puzzle = await buildSource(scheduled).source(date);
    const db = buildStore();
    db.deny();
    const issue = () => storeOriginalPrimary(db.client, puzzle, 'points-v4', 1);
    await expect(issue()).rejects.toThrow(/^Unable to verify original Daily issuance\.$/);
    db.fail();
    await expect(issue()).rejects.toThrow(/^Unable to verify original Daily issuance\.$/);
    expect(db.attempts()).toBe(1);
  });

  it.each([
    { issued_at: '2026-07-24T07:00:00Z' },
    { issued_at: 'not a date' },
    { puzzle_date: '2026-07-25' },
    { puzzle_id: 'archive-beta' },
    { puzzle_number: 0 },
    { ruleset_version: 'points-v3' },
    { editorial_revision: -1 },
    { clue_snapshot: { secret: 'invalid' } },
  ])('rejects corrupt stored receipt fields: %j', async (fields) => {
    const { readOriginalPrimary, storeOriginalPrimary } = await import('./serverOriginalPrimaryStore');
    const puzzle = await buildSource(scheduled).source(date);
    const db = buildStore();
    await storeOriginalPrimary(db.client, puzzle, 'points-v4', 1);
    db.corrupt(fields);
    await expect(readOriginalPrimary(db.client, date)).rejects.toThrow(/^Unable to verify original Daily issuance\.$/);
    await expect(storeOriginalPrimary(db.client, puzzle, 'points-v4', 1))
      .rejects.toThrow(/^Unable to verify original Daily issuance\.$/);
    expect(db.attempts()).toBe(1);
  });
});
