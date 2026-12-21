import { createHash } from 'node:crypto';
import {
  createCustomLineupIssuedClueSnapshot,
  type CustomLineupIssuedChallenge,
} from '@initial-baseball/daily';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import {
  createServerCustomLineupV2CreationService,
} from './serverCustomLineupV2Creation';

const ID = 'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const DATE = '2026-10-15T20:00:00.000Z';
const ENV = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'private' };
const players = (n: number) => Array.from({ length: n }, (_, i) => 'player-' + (i + 1));

function clueSnapshot(ids: readonly string[]) {
  return createCustomLineupIssuedClueSnapshot({
    hintLayout: [
      { slot: 1, hintType: 'main_decade', displayLabel: 'Main decade' },
      { slot: 2, hintType: 'teams', displayLabel: 'Teams' },
      { slot: 3, hintType: 'position', displayLabel: 'Position' },
      { slot: 4, hintType: 'stats', displayLabel: 'Stats' },
    ],
    pitches: ids.map((canonicalPlayerId, index) => ({
      pitchNumber: index + 1, canonicalPlayerId, initials: 'P' + (index + 1),
      hintValues: ['2000s', 'NYM', 'SS', 'HR 300'],
    })),
  });
}

function setup(environment: Record<string, string | undefined> = ENV) {
  const client = {} as SupabaseClient;
  const insertIfAbsent = vi.fn(async (challenge: CustomLineupIssuedChallenge): Promise<{
    status: 'inserted' | 'existing'; challenge: CustomLineupIssuedChallenge;
  }> => ({ status: 'inserted', challenge }));
  const dependencies = {
    createSupabaseClient: vi.fn(() => client),
    createRepository: vi.fn(() => ({ insertIfAbsent })),
    materializeClues: vi.fn((ids: readonly string[]) => clueSnapshot(ids)),
    mintUuid: vi.fn(() => '123e4567-e89b-42d3-a456-426614174000'),
    issuedAt: vi.fn(() => DATE),
    mintOwnerCapability: vi.fn(() => 'A'.repeat(43)),
  };
  const service = createServerCustomLineupV2CreationService({ environment, dependencies });
  return { service, insertIfAbsent, dependencies };
}

describe('private Custom Lineup v2 issuance', () => {
  it('blocks nondefault issuance without an explicit server readiness setting', async () => {
    for (const cap of [1, 2] as const) {
      const { service, dependencies, insertIfAbsent } = setup();
      await expect(service.issueForAccount(
        { canonicalPlayerIds: players(3), strikeLimit: cap }, 'Future setting',
        '123e4567-e89b-42d3-a456-426614174099',
      )).rejects.toMatchObject({ kind: 'invalid_selection' });
      expect(dependencies.materializeClues).not.toHaveBeenCalled();
      expect(insertIfAbsent).not.toHaveBeenCalled();
    }
  });

  it.each([1, 2, 3] as const)('freezes approved cap %i only under trusted account issuance', async strikeLimit => {
    const { service, insertIfAbsent } = setup({ ...ENV, CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED: 'true' });
    const accountId = '123e4567-e89b-42d3-a456-426614174099';
    expect(await service.issueForAccount(
      { canonicalPlayerIds: players(3), strikeLimit }, 'Future setting', accountId,
    )).toEqual({ puzzleId: ID });
    expect(insertIfAbsent).toHaveBeenCalledWith(
      expect.objectContaining({ strikeLimit, canonicalPlayerIds: players(3) }),
      'Future setting', undefined, accountId,
    );
    if (strikeLimit !== 3) {
      const old = setup({ ...ENV, CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED: 'true' });
      await expect(old.service.issueAnonymous({ canonicalPlayerIds: players(3), strikeLimit },
        'Anonymous test')).rejects.toMatchObject({ kind: 'invalid_selection' });
      expect(old.insertIfAbsent).not.toHaveBeenCalled();
    }
  });

  it('rejects malformed and extraneous strike settings before any player or database access', async () => {
    for (const strikeLimit of [null, undefined, 0, 4, -1, '2', 1.5, false]) {
      const { service, dependencies } = setup({ ...ENV, CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED: 'true' });
      await expect(service.issueForAccount(
        { canonicalPlayerIds: players(3), strikeLimit }, 'Valid title',
        '123e4567-e89b-42d3-a456-426614174099',
      )).rejects.toMatchObject({ kind: 'invalid_selection' });
      expect(dependencies.materializeClues).not.toHaveBeenCalled();
      expect(dependencies.createSupabaseClient).not.toHaveBeenCalled();
    }
    const { service, dependencies } = setup({ ...ENV, CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED: 'true' });
    await expect(service.issueForAccount({ canonicalPlayerIds: players(3), strikeLimit: 2,
      creatorAccountId: 'spoofed' }, 'Valid title',
      '123e4567-e89b-42d3-a456-426614174099',
    )).rejects.toMatchObject({ kind: 'invalid_selection' });
    expect(dependencies.materializeClues).not.toHaveBeenCalled();
  });

  it('defaults omitted strikes to three even while the variable gate is enabled', async () => {
    const { service, insertIfAbsent } = setup({ ...ENV, CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED: 'true' });
    await service.issueForAccount({ canonicalPlayerIds: players(3) }, 'Old draft',
      '123e4567-e89b-42d3-a456-426614174099');
    expect(insertIfAbsent).toHaveBeenCalledWith(
      expect.objectContaining({ strikeLimit: 3 }), 'Old draft', undefined,
      '123e4567-e89b-42d3-a456-426614174099');
  });
  it.each([1, 5, 9, 10])('freezes exactly %i ordered canonical batters and returns only an opaque ID', async n => {
    const { service, insertIfAbsent, dependencies } = setup();
    const ids = players(n).reverse();
    const result = await service.issue({ canonicalPlayerIds: ids });
    expect(result).toEqual({ puzzleId: ID });
    expect(Object.keys(result)).toEqual(['puzzleId']);
    const stored = insertIfAbsent.mock.calls[0]?.[0];
    expect(stored).toMatchObject({
      schemaVersion: 2, rulesetVersion: 'points-v4', puzzleId: ID,
      issuedAt: DATE, canonicalPlayerIds: ids,
    });
    expect(stored?.clueSnapshot.pitches.map(p => p.canonicalPlayerId)).toEqual(ids);
    expect(Object.isFrozen(stored?.clueSnapshot.pitches[0]?.hintValues)).toBe(true);
    expect(dependencies.materializeClues).toHaveBeenCalledWith(ids, ['main_decade', 'teams', 'position', 'stats']);
    expect(dependencies.createRepository).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result)).not.toContain('HR 300');
    expect(JSON.stringify(result)).not.toContain('player-');
  });

  it('persists a normalized title with issuance, but keeps the answer-free response', async () => {
    const { service, insertIfAbsent } = setup();
    const result = await service.issue({ canonicalPlayerIds: players(1) }, '  Mets   Legends  ');
    expect(result).toEqual({ puzzleId: ID });
    expect(insertIfAbsent).toHaveBeenCalledWith(expect.anything(), 'Mets Legends');
    expect(JSON.stringify(result)).not.toContain('Mets');
  });

  it('issues to a verified account UUID in the same frozen row, with no owner code', async () => {
    const { service, insertIfAbsent, dependencies } = setup();
    const accountId = '123e4567-e89b-42d3-a456-426614174099';
    const result = await service.issueForAccount(
      { canonicalPlayerIds: players(9) }, '  Historical   Dodgers ', accountId,
    );
    expect(result).toEqual({ puzzleId: ID });
    expect(insertIfAbsent).toHaveBeenCalledWith(
      expect.objectContaining({ schemaVersion: 2, puzzleId: ID }),
      'Historical Dodgers', undefined, accountId,
    );
    expect(dependencies.mintOwnerCapability).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain(accountId);
    expect(JSON.stringify(result)).not.toContain('player-');
  });

  it('rejects invalid account identity and titles before catalog or DB work', async () => {
    for (const accountId of ['', 'user@example.test', '../admin', 'not-a-uuid',
      '123e4567-e89b-42d3-7456-426614174099', '123e4567-e89b-42d3-c456-426614174099']) {
      const { service, dependencies } = setup();
      await expect(service.issueForAccount(
        { canonicalPlayerIds: players(3) }, 'Valid Title', accountId,
      )).rejects.toMatchObject({ kind: 'invalid_selection' });
      expect(dependencies.materializeClues).not.toHaveBeenCalled();
      expect(dependencies.createSupabaseClient).not.toHaveBeenCalled();
    }
    const { service, dependencies } = setup();
    await expect(service.issueForAccount(
      { canonicalPlayerIds: players(3) }, '<script>', '123e4567-e89b-42d3-a456-426614174099',
    )).rejects.toMatchObject({ kind: 'invalid_selection' });
    expect(dependencies.materializeClues).not.toHaveBeenCalled();
  });

  it('creates a separate random owner management code and stores only its digest', async () => {
    const { service, insertIfAbsent, dependencies } = setup();
    const response = await service.issueAnonymous({ canonicalPlayerIds: players(2) },
      '  Subway   Series ');
    expect(response).toEqual({ puzzleId: ID, ownerCapability: 'A'.repeat(43) });
    const digest = createHash('sha256').update(response.ownerCapability).digest('hex');
    expect(insertIfAbsent).toHaveBeenCalledWith(expect.anything(), 'Subway Series', digest);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digest).not.toContain(response.ownerCapability);
    expect(dependencies.mintOwnerCapability).toHaveBeenCalledOnce();
    const old = await service.issue({ canonicalPlayerIds: players(1) });
    expect(old).toEqual({ puzzleId: ID });
    expect(insertIfAbsent).toHaveBeenLastCalledWith(expect.anything(), undefined);
    expect(dependencies.mintOwnerCapability).toHaveBeenCalledOnce();
  });

  it('documents retry after a committed but lost anonymous response without capability recovery', async () => {
    const { service, insertIfAbsent, dependencies } = setup();
    const secondUuid = '123e4567-e89b-42d3-a456-426614174001';
    dependencies.mintUuid.mockReturnValueOnce('123e4567-e89b-42d3-a456-426614174000')
      .mockReturnValueOnce(secondUuid);
    dependencies.mintOwnerCapability.mockReturnValueOnce('A'.repeat(43))
      .mockReturnValueOnce('B'.repeat(43));
    const payload = { canonicalPlayerIds: players(2) };

    // The first issuance commits; its response is deliberately not delivered
    // to the simulated client. This does not simulate a real network cut.
    const undelivered = await service.issueAnonymous(payload, 'Lost response fixture');
    expect(insertIfAbsent).toHaveBeenCalledTimes(1);
    const retried = await service.issueAnonymous(payload, 'Lost response fixture');

    // Current Phase 1 contract has no idempotency key or owner-code readback:
    // the retry creates a distinct immutable record and consumes another
    // creation. The first plaintext owner credential is not recoverable.
    expect(retried).toEqual({
      puzzleId: 'custom-lineup-v2-' + secondUuid, ownerCapability: 'B'.repeat(43),
    });
    expect(retried.puzzleId).not.toBe(undelivered.puzzleId);
    expect(retried.ownerCapability).not.toBe(undelivered.ownerCapability);
    expect(insertIfAbsent).toHaveBeenCalledTimes(2);
    for (const [callIndex, response] of [undelivered, retried].entries()) {
      expect(insertIfAbsent).toHaveBeenNthCalledWith(callIndex + 1,
        expect.objectContaining({
          puzzleId: response.puzzleId, canonicalPlayerIds: players(2),
        }),
        'Lost response fixture',
        createHash('sha256').update(response.ownerCapability).digest('hex'));
    }
    expect(JSON.stringify(insertIfAbsent.mock.calls)).not.toContain('A'.repeat(43));
    expect(JSON.stringify(insertIfAbsent.mock.calls)).not.toContain('B'.repeat(43));
  });

  it('fails closed when owner code generation is malformed or insert collides', async () => {
    const { service, insertIfAbsent, dependencies } = setup();
    dependencies.mintOwnerCapability.mockReturnValueOnce('short');
    await expect(service.issueAnonymous({canonicalPlayerIds: players(1)}, 'Valid Title'))
      .rejects.toThrow();
    expect(insertIfAbsent).not.toHaveBeenCalled();
    insertIfAbsent.mockResolvedValueOnce({ status: 'existing',
      challenge: {} as CustomLineupIssuedChallenge });
    await expect(service.issueAnonymous({ canonicalPlayerIds: players(1)}, 'Valid Title'))
      .rejects.toMatchObject({ kind: 'immutable_conflict' });
  });

  it('refuses malformed titles before player materialization or storage', async () => {
    for (const title of ['', 'a', '<img>', '\uFE0F\uFE0F\uFE0F', 'x'.repeat(61)]) {
      const { service, dependencies } = setup();
      await expect(service.issue({ canonicalPlayerIds: players(1) }, title))
        .rejects.toMatchObject({ kind: 'invalid_selection' });
      expect(dependencies.materializeClues).not.toHaveBeenCalled();
      expect(dependencies.createSupabaseClient).not.toHaveBeenCalled();
    }
  });

  it.each([
    null, [], {}, { canonicalPlayerIds: [] },
    { canonicalPlayerIds: players(11) },
    { canonicalPlayerIds: ['player-1', 'player-1'] },
    { canonicalPlayerIds: [' player-1'] },
    { canonicalPlayerIds: [15] },
    { canonicalPlayerIds: players(1), rulesetVersion: 'points-v4' },
  ])('rejects invalid selection %j before touching player catalog or storage', async payload => {
    const { service, dependencies } = setup();
    await expect(service.issue(payload)).rejects.toMatchObject({ kind: 'invalid_selection' });
    expect(dependencies.materializeClues).not.toHaveBeenCalled();
    expect(dependencies.createSupabaseClient).not.toHaveBeenCalled();
  });

  it('hides lookup and clue errors without writing records', async () => {
    const { service, dependencies } = setup();
    dependencies.materializeClues.mockImplementationOnce(() => {
      throw new Error('unreleased canonical-player-42 hint');
    });
    await expect(service.issue({ canonicalPlayerIds: players(1) }))
      .rejects.toMatchObject({ kind: 'unsupported_players',
        message: expect.not.stringContaining('canonical-player-42') });
    expect(dependencies.createRepository).not.toHaveBeenCalled();
  });

  it('refuses missing hints, contradictory frozen identities and immutable collisions', async () => {
    const { service, dependencies, insertIfAbsent } = setup();
    dependencies.materializeClues.mockReturnValueOnce(clueSnapshot(['another-player']));
    await expect(service.issue({ canonicalPlayerIds: players(1) }))
      .rejects.toMatchObject({ kind: 'unsupported_players' });
    expect(insertIfAbsent).not.toHaveBeenCalled();
    insertIfAbsent.mockImplementationOnce(async challenge => ({ status: 'existing' as const, challenge }));
    await expect(service.issue({ canonicalPlayerIds: players(1) }))
      .rejects.toMatchObject({ kind: 'immutable_conflict' });
  });

  it('rejects storage mutation and does not surface provider internals in the success payload', async () => {
    const { service, insertIfAbsent } = setup();
    insertIfAbsent.mockImplementationOnce(async challenge => ({
      status: 'inserted' as const,
      challenge: { ...challenge, issuedAt: '2026-10-15T21:00:00.000Z' },
    }));
    await expect(service.issue({ canonicalPlayerIds: players(1) }))
      .rejects.toMatchObject({ kind: 'immutable_conflict' });
  });
});

it.each([1,2,10])('restricts new account lineups of size %i before materialization',async n=>{
 const {service,dependencies}=setup();
 await expect(service.issueForAccount({canonicalPlayerIds:players(n)},'New lineup',
   '123e4567-e89b-42d3-a456-426614174099')).rejects.toMatchObject({kind:'invalid_selection'});
 expect(dependencies.materializeClues).not.toHaveBeenCalled();
});

it('preserves the position-first draft preset in the new recipe contract',async()=>{
 const {service,dependencies}=setup();
 await service.issueForAccount({canonicalPlayerIds:players(3),hintOrder:'position-first'},
   'New lineup','123e4567-e89b-42d3-a456-426614174099');
 expect(dependencies.materializeClues).toHaveBeenCalledWith(players(3), ['position','main_decade','teams','stats']);
});
