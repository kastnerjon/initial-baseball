import {
  POINTS_V3_DAILY_RULESET_VERSION,
  POINTS_V4_DAILY_RULESET_VERSION,
  type DailyPublicPuzzle,
} from '@initial-baseball/shared';
import type { DailyNineComparisonService } from '@initial-baseball/daily';
import { describe, expect, it, vi } from 'vitest';
import {
  DailyNineComparisonRequestError,
  createDailyNineComparisonReadService,
} from './dailyNineComparisonReadService';

const PUZZLE: DailyPublicPuzzle = {
  id: 'daily-2026-09-19-editorial-a9429f70',
  puzzleDate: '2026-09-19',
  puzzleNumber: 146,
  status: 'scheduled',
  hintConfig: [],
  statsHintConfig: { hitter: [], pitcher: [] },
  pitches: Array.from({ length: 9 }, (_, index) => ({
    pitchNumber: index + 1,
    initials: `P${index + 1}`,
  })),
};

describe('Daily Nine comparison read service', () => {
  it('derives exact at-bat population identity from the authoritative puzzle', async () => {
    const comparison = comparisonService();
    comparison.getAtBat = vi.fn().mockResolvedValue({
      puzzleId: PUZZLE.id,
      puzzleDate: PUZZLE.puzzleDate,
      puzzleNumber: PUZZLE.puzzleNumber,
      rulesetVersion: POINTS_V3_DAILY_RULESET_VERSION,
      pitchNumber: 4,
      resolvedAtBatCount: 3,
      averagePoints: 5,
    });
    const loadAuthoritativePuzzle = vi.fn().mockResolvedValue(PUZZLE);
    const service = createService({ comparison, loadAuthoritativePuzzle });

    await expect(service.readAtBat({
      puzzleDate: '2026-09-19',
      rulesetVersion: 'points-v3',
      pitchNumber: '4',
    })).resolves.toEqual({
      schemaVersion: 1,
      kind: 'at-bat',
      comparison: {
        puzzleId: PUZZLE.id,
        puzzleDate: PUZZLE.puzzleDate,
        puzzleNumber: PUZZLE.puzzleNumber,
        rulesetVersion: 'points-v3',
        pitchNumber: 4,
        resolvedAtBatCount: 3,
        averagePoints: 5,
      },
      freshness: {
        sourceReadAt: '2026-09-19T23:30:00.000Z',
        cacheStatus: 'live',
      },
    });

    expect(loadAuthoritativePuzzle).toHaveBeenCalledWith('2026-09-19', undefined);
    expect(comparison.getAtBat).toHaveBeenCalledWith({
      puzzleId: PUZZLE.id,
      puzzleDate: PUZZLE.puzzleDate,
      puzzleNumber: PUZZLE.puzzleNumber,
      rulesetVersion: POINTS_V3_DAILY_RULESET_VERSION,
      pitchNumber: 4,
    });
    expect(comparison.getCompletedGames).not.toHaveBeenCalled();
  });

  it('validates and forwards one anonymous exclusion identity to both provider reads', async () => {
    const comparison = comparisonService();
    comparison.getAtBat = vi.fn().mockResolvedValue({
      puzzleId: PUZZLE.id,
      puzzleDate: PUZZLE.puzzleDate,
      puzzleNumber: PUZZLE.puzzleNumber,
      rulesetVersion: POINTS_V3_DAILY_RULESET_VERSION,
      excludedResultId: 'attempt-one',
      pitchNumber: 4,
      resolvedAtBatCount: 2,
      averagePoints: 3,
    });
    comparison.getCompletedGames = vi.fn().mockResolvedValue({
      puzzleId: PUZZLE.id,
      puzzleDate: PUZZLE.puzzleDate,
      puzzleNumber: PUZZLE.puzzleNumber,
      rulesetVersion: POINTS_V3_DAILY_RULESET_VERSION,
      excludedResultId: 'attempt-one',
      completedGameCount: 1,
      averageTotalPoints: 30,
      scoreHistogram: Array.from({ length: 64 }, (_, points) => points === 30 ? 1 : 0),
    });
    const service = createService({ comparison });

    await expect(service.readAtBat({
      puzzleDate: '2026-09-19',
      rulesetVersion: 'points-v3',
      pitchNumber: '4',
      excludedResultId: 'attempt-one',
    })).resolves.toMatchObject({
      comparison: { excludedResultId: 'attempt-one' },
    });
    await expect(service.readCompleted({
      puzzleDate: '2026-09-19',
      rulesetVersion: 'points-v3',
      excludedResultId: 'attempt-one',
    })).resolves.toMatchObject({
      comparison: { excludedResultId: 'attempt-one' },
    });

    expect(comparison.getAtBat).toHaveBeenCalledWith(expect.objectContaining({
      excludedResultId: 'attempt-one',
    }));
    expect(comparison.getCompletedGames).toHaveBeenCalledWith(expect.objectContaining({
      excludedResultId: 'attempt-one',
    }));
  });

  it.each(['', 'space value', 'attempt.one', 'x'.repeat(129)])(
    'rejects malformed exclusion identity %j before authoritative/provider reads',
    async (excludedResultId) => {
      const comparison = comparisonService();
      const loadAuthoritativePuzzle = vi.fn().mockResolvedValue(PUZZLE);
      const service = createService({ comparison, loadAuthoritativePuzzle });

      await expect(service.readAtBat({
        puzzleDate: '2026-09-19',
        rulesetVersion: 'points-v3',
        pitchNumber: '1',
        excludedResultId,
      })).rejects.toMatchObject({ code: 'invalid_request' });
      expect(loadAuthoritativePuzzle).not.toHaveBeenCalled();
      expect(comparison.getAtBat).not.toHaveBeenCalled();
    },
  );

  it('routes exact points-v4 identity through at-bat and completed reads', async () => {
    const comparison = comparisonService();
    comparison.getAtBat = vi.fn().mockResolvedValue({
      puzzleId: PUZZLE.id,
      puzzleDate: PUZZLE.puzzleDate,
      puzzleNumber: PUZZLE.puzzleNumber,
      rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION,
      pitchNumber: 2,
      resolvedAtBatCount: 3,
      averagePoints: 1.5,
    });
    comparison.getCompletedGames = vi.fn().mockResolvedValue({
      puzzleId: PUZZLE.id,
      puzzleDate: PUZZLE.puzzleDate,
      puzzleNumber: PUZZLE.puzzleNumber,
      rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION,
      completedGameCount: 2,
      averageTotalPoints: 18.5,
      scoreHistogram: Array.from({ length: 73 }, (_, index) =>
        index === 1 || index === 72 ? 1 : 0),
    });
    const service = createService({ comparison });

    await expect(service.readAtBat({
      puzzleDate: '2026-09-19',
      rulesetVersion: 'points-v4',
      pitchNumber: '2',
    })).resolves.toMatchObject({
      comparison: {
        rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION,
        pitchNumber: 2,
        averagePoints: 1.5,
      },
    });
    await expect(service.readCompleted({
      puzzleDate: '2026-09-19',
      rulesetVersion: 'points-v4',
    })).resolves.toMatchObject({
      comparison: {
        rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION,
        completedGameCount: 2,
        averageTotalPoints: 18.5,
      },
    });

    expect(comparison.getAtBat).toHaveBeenCalledWith({
      puzzleId: PUZZLE.id,
      puzzleDate: PUZZLE.puzzleDate,
      puzzleNumber: PUZZLE.puzzleNumber,
      rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION,
      pitchNumber: 2,
    });
    expect(comparison.getCompletedGames).toHaveBeenCalledWith({
      puzzleId: PUZZLE.id,
      puzzleDate: PUZZLE.puzzleDate,
      puzzleNumber: PUZZLE.puzzleNumber,
      rulesetVersion: POINTS_V4_DAILY_RULESET_VERSION,
    });
  });

  it('keeps completed reads independent and user-independent', async () => {
    const comparison = comparisonService();
    comparison.getCompletedGames = vi.fn().mockResolvedValue({
      puzzleId: PUZZLE.id,
      puzzleDate: PUZZLE.puzzleDate,
      puzzleNumber: PUZZLE.puzzleNumber,
      rulesetVersion: POINTS_V3_DAILY_RULESET_VERSION,
      completedGameCount: 2,
      averageTotalPoints: 34.5,
      scoreHistogram: Array.from({ length: 64 }, (_, points) =>
        points === 31 || points === 38 ? 1 : 0),
    });
    const service = createService({ comparison });

    const result = await service.readCompleted({
      puzzleDate: '2026-09-19',
      rulesetVersion: 'points-v3',
    });

    expect(result.kind).toBe('completed');
    expect(result.comparison.completedGameCount).toBe(2);
    expect(result.comparison.scoreHistogram[31]).toBe(1);
    expect(result.freshness).toEqual({
      sourceReadAt: '2026-09-19T23:30:00.000Z',
      cacheStatus: 'live',
    });
    expect(comparison.getAtBat).not.toHaveBeenCalled();
  });

  it.each([
    [{ puzzleDate: null, rulesetVersion: 'points-v3', pitchNumber: '1' }, 'invalid_request'],
    [{ puzzleDate: '2026-02-30', rulesetVersion: 'points-v3', pitchNumber: '1' }, 'invalid_request'],
    [{ puzzleDate: '2026-09-19', rulesetVersion: null, pitchNumber: '1' }, 'invalid_request'],
    [{ puzzleDate: '2026-09-19', rulesetVersion: 'classic-inning-v1', pitchNumber: '1' }, 'unsupported_ruleset'],
    [{ puzzleDate: '2026-09-19', rulesetVersion: 'points-v2', pitchNumber: '1' }, 'unsupported_ruleset'],
    [{ puzzleDate: '2026-09-19', rulesetVersion: 'points-v3', pitchNumber: null }, 'invalid_request'],
    [{ puzzleDate: '2026-09-19', rulesetVersion: 'points-v3', pitchNumber: '0' }, 'invalid_request'],
    [{ puzzleDate: '2026-09-19', rulesetVersion: 'points-v3', pitchNumber: '10' }, 'invalid_request'],
  ])('rejects invalid at-bat routing before provider reads', async (request, code) => {
    const comparison = comparisonService();
    const loadAuthoritativePuzzle = vi.fn().mockResolvedValue(PUZZLE);
    const service = createService({ comparison, loadAuthoritativePuzzle });

    await expect(service.readAtBat(request)).rejects.toMatchObject({
      name: 'DailyNineComparisonRequestError',
      code,
    });
    expect(loadAuthoritativePuzzle).not.toHaveBeenCalled();
    expect(comparison.getAtBat).not.toHaveBeenCalled();
  });

  it('rejects future Daily dates before loading a puzzle', async () => {
    const loadAuthoritativePuzzle = vi.fn().mockResolvedValue(PUZZLE);
    const service = createService({ loadAuthoritativePuzzle });

    await expect(service.readCompleted({
      puzzleDate: '2026-09-20',
      rulesetVersion: 'points-v3',
    })).rejects.toMatchObject({
      code: 'invalid_puzzle',
    });
    expect(loadAuthoritativePuzzle).not.toHaveBeenCalled();
  });

  it('fails closed when authoritative puzzle metadata disagrees with requested date', async () => {
    const service = createService({
      loadAuthoritativePuzzle: vi.fn().mockResolvedValue({
        ...PUZZLE,
        puzzleDate: '2026-09-18',
      }),
    });

    await expect(service.readCompleted({
      puzzleDate: '2026-09-19',
      rulesetVersion: 'points-v3',
    })).rejects.toBeInstanceOf(DailyNineComparisonRequestError);
  });

  it('captures sourceReadAt immediately before the comparison source read', async () => {
    const order: string[] = [];
    const comparison = comparisonService();
    comparison.getAtBat = vi.fn().mockImplementation(async () => {
      order.push('read');
      return {
        puzzleId: PUZZLE.id,
        puzzleDate: PUZZLE.puzzleDate,
        puzzleNumber: PUZZLE.puzzleNumber,
        rulesetVersion: POINTS_V3_DAILY_RULESET_VERSION,
        pitchNumber: 1,
        resolvedAtBatCount: 0,
        averagePoints: null,
      };
    });
    const service = createDailyNineComparisonReadService({
      comparison,
      loadAuthoritativePuzzle: async () => PUZZLE,
      getCurrentDailyDate: () => '2026-09-19',
      now: () => {
        order.push('clock');
        return new Date('2026-09-19T23:30:00.000Z');
      },
    });

    await service.readAtBat({
      puzzleDate: '2026-09-19',
      rulesetVersion: 'points-v3',
      pitchNumber: '1',
    });

    expect(order).toEqual(['clock', 'read']);
  });

  it('does not turn provider failures into request errors', async () => {
    const comparison = comparisonService();
    const providerFailure = new Error('provider unavailable');
    comparison.getCompletedGames = vi.fn().mockRejectedValue(providerFailure);
    const service = createService({ comparison });

    await expect(service.readCompleted({
      puzzleDate: '2026-09-19',
      rulesetVersion: 'points-v3',
    })).rejects.toBe(providerFailure);
  });
});

function createService(overrides: {
  comparison?: DailyNineComparisonService;
  loadAuthoritativePuzzle?: (date: string) => Promise<DailyPublicPuzzle>;
} = {}) {
  return createDailyNineComparisonReadService({
    comparison: overrides.comparison ?? comparisonService(),
    loadAuthoritativePuzzle: overrides.loadAuthoritativePuzzle ?? (async () => PUZZLE),
    getCurrentDailyDate: () => '2026-09-19',
    now: () => new Date('2026-09-19T23:30:00.000Z'),
  });
}

function comparisonService(): DailyNineComparisonService {
  return {
    getAtBat: vi.fn(),
    getCompletedGames: vi.fn(),
  };
}

it('authorizes the requested scorecard once before projecting its nine slots', async () => {
  const comparison = comparisonService();
  const loadAuthoritativePuzzle = vi.fn(async () => PUZZLE);
  const service = createService({ comparison, loadAuthoritativePuzzle });
  const input = { puzzleDate: PUZZLE.puzzleDate, rulesetVersion: 'points-v4', excludedResultId: 'own' };
  await expect(service.readScorecard({ ...input, puzzleDate: '2099-01-01' })).rejects.toThrow();
  expect(comparison.getAtBat).not.toHaveBeenCalled();
  await expect(service.readScorecard(input)).resolves.toHaveLength(9);
  expect(loadAuthoritativePuzzle).toHaveBeenCalledOnce();
  expect(comparison.getAtBat).toHaveBeenCalledTimes(9);
  expect(comparison.getAtBat).toHaveBeenLastCalledWith({ ...input, puzzleNumber: PUZZLE.puzzleNumber,
    puzzleId: PUZZLE.id, pitchNumber: 9 });
});
