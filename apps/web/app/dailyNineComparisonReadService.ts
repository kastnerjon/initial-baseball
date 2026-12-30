import {
  DAILY_AT_BAT_COUNT,
  type DailyNineComparisonService,
} from '@initial-baseball/daily';
import {
  DAILY_NINE_COMPARISON_API_SCHEMA_VERSION,
  POINTS_V4_DAILY_RULESET_VERSION,
  isDailyNineComparisonApiRulesetVersion,
  type DailyNineAtBatComparisonApiResponse,
  type DailyNineComparisonApiErrorCode,
  type DailyNineComparisonApiRulesetVersion,
  type DailyNineCompletedComparisonApiResponse,
  type DailyPublicPuzzle,
} from '@initial-baseball/shared';
import { isArchiveBetaDailyPuzzleId, isSecondaryOfficialDailyEditionId } from './dailyGameplayPersistenceAuthority';

export type DailyNineComparisonRequestErrorCode = Exclude<
  DailyNineComparisonApiErrorCode,
  'comparison_unavailable'
>;

export class DailyNineComparisonRequestError extends Error {
  constructor(
    public readonly code: DailyNineComparisonRequestErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DailyNineComparisonRequestError';
  }
}

type DailyNineComparisonBaseRequest = {
  puzzleId?: string | null;
  puzzleDate: string | null;
  rulesetVersion: string | null;
  excludedResultId?: string | null;
};

export type DailyNineAtBatComparisonReadRequest = DailyNineComparisonBaseRequest & {
  pitchNumber: string | null;
};

export type DailyNineCompletedComparisonReadRequest = DailyNineComparisonBaseRequest;

type CreateDailyNineComparisonReadServiceInput = {
  comparison: DailyNineComparisonService;
  loadAuthoritativePuzzle: (puzzleDate: string, puzzleId?: string) => Promise<DailyPublicPuzzle>;
  getCurrentDailyDate: () => string;
  now?: () => Date;
};

export function createDailyNineComparisonReadService({
  comparison,
  loadAuthoritativePuzzle,
  getCurrentDailyDate,
  now = () => new Date(),
}: CreateDailyNineComparisonReadServiceInput) {
  async function loadComparisonPuzzle(puzzleDate: string, puzzleId?: string): Promise<DailyPublicPuzzle> {
    const puzzle = await loadAuthoritativePuzzle(puzzleDate, puzzleId);
    // The omitted-ID primary route must not turn into an implicit edition cohort.
    if (isSecondaryOfficialDailyEditionId(puzzle.id)
      || puzzle.puzzleDate !== puzzleDate || (puzzleId !== undefined && puzzle.id !== puzzleId)) {
      throw new DailyNineComparisonRequestError(
        'invalid_puzzle',
        'Authoritative Daily puzzle does not match requested identity.',
      );
    }
    return puzzle;
  }

  async function authorize(request: DailyNineComparisonBaseRequest) {
    const { puzzleId, puzzleDate, rulesetVersion, excludedResultId } = requireBaseRequest(
      request, getCurrentDailyDate(),
    );
    const puzzle = await loadComparisonPuzzle(puzzleDate, puzzleId);
    return {
      puzzleId: puzzle.id, puzzleDate, puzzleNumber: puzzle.puzzleNumber, rulesetVersion,
      ...(excludedResultId === undefined ? {} : { excludedResultId }),
    };
  }

  type Cohort = Awaited<ReturnType<typeof authorize>>;

  async function scorecard(key: Cohort) {
    const sourceReadAt = requireIsoTimestamp(now());
    return Promise.all(Array.from({ length: DAILY_AT_BAT_COUNT }, async (_, index): Promise<DailyNineAtBatComparisonApiResponse> => ({
      schemaVersion: DAILY_NINE_COMPARISON_API_SCHEMA_VERSION,
      kind: 'at-bat',
      comparison: await comparison.getAtBat({ ...key, pitchNumber: index + 1 }),
      freshness: { sourceReadAt, cacheStatus: 'live' },
    })));
  }

  async function completed(key: Cohort): Promise<DailyNineCompletedComparisonApiResponse> {
    const sourceReadAt = requireIsoTimestamp(now());
    return {
      schemaVersion: DAILY_NINE_COMPARISON_API_SCHEMA_VERSION,
      kind: 'completed',
      comparison: await comparison.getCompletedGames(key),
      freshness: { sourceReadAt, cacheStatus: 'live' },
    };
  }

  return {
    async readResults(request: DailyNineComparisonBaseRequest) {
      if (request.rulesetVersion !== POINTS_V4_DAILY_RULESET_VERSION || !request.puzzleId) {
        invalidRequest('Combined results require an exact points-v4 puzzle.');
      }
      const key = await authorize(request);
      // Only the common authorization gates both reads. Never serialize provider errors.
      const [slots, total] = await Promise.allSettled([scorecard(key), completed(key)]);
      if (slots.status === 'rejected' && total.status === 'rejected') throw slots.reason;
      return {
        scorecard: slots.status === 'fulfilled' ? slots.value : null,
        completed: total.status === 'fulfilled' ? total.value : null,
      };
    },

    async readScorecard(request: DailyNineComparisonBaseRequest) {
      return scorecard(await authorize(request));
    },

    async readAtBat(
      request: DailyNineAtBatComparisonReadRequest,
    ): Promise<DailyNineAtBatComparisonApiResponse> {
      const { puzzleId, puzzleDate, rulesetVersion, excludedResultId } = requireBaseRequest(
        request,
        getCurrentDailyDate(),
      );
      const pitchNumber = requirePitchNumber(request.pitchNumber);
      const puzzle = await loadComparisonPuzzle(puzzleDate, puzzleId);
      const sourceReadAt = requireIsoTimestamp(now());
      const aggregate = await comparison.getAtBat({
        puzzleId: puzzle.id,
        puzzleDate: puzzle.puzzleDate,
        puzzleNumber: puzzle.puzzleNumber,
        rulesetVersion,
        pitchNumber,
        ...(excludedResultId === undefined ? {} : { excludedResultId }),
      });

      return {
        schemaVersion: DAILY_NINE_COMPARISON_API_SCHEMA_VERSION,
        kind: 'at-bat',
        comparison: aggregate,
        freshness: {
          sourceReadAt,
          cacheStatus: 'live',
        },
      };
    },

    async readCompleted(request: DailyNineCompletedComparisonReadRequest) {
      return completed(await authorize(request));
    },
  };
}

function requireBaseRequest(
  request: DailyNineComparisonBaseRequest,
  currentDailyDate: string,
): {
  puzzleId: string | undefined;
  puzzleDate: string;
  rulesetVersion: DailyNineComparisonApiRulesetVersion;
  excludedResultId: string | undefined;
} {
  if (request.rulesetVersion === null || request.rulesetVersion.trim() === '') {
    invalidRequest('ruleset is required.');
  }
  if (!isDailyNineComparisonApiRulesetVersion(request.rulesetVersion)) {
    throw new DailyNineComparisonRequestError(
      'unsupported_ruleset',
      'Daily Nine comparison ruleset is unsupported.',
    );
  }

  const puzzleId = request.puzzleId ?? undefined;
  if (puzzleId !== undefined && (puzzleId.trim().length === 0 || puzzleId.length > 200)) {
    invalidRequest('puzzleId must be a non-empty identity of at most 200 characters.');
  }
  // A valid roster is not evidence of an admitted competitive edition.
  if (isSecondaryOfficialDailyEditionId(puzzleId)) {
    throw new DailyNineComparisonRequestError(
      'invalid_puzzle',
      'Secondary official Daily comparisons are not enabled.',
    );
  }
  if (isArchiveBetaDailyPuzzleId(puzzleId)
    && request.rulesetVersion !== POINTS_V4_DAILY_RULESET_VERSION) {
    throw new DailyNineComparisonRequestError(
      'unsupported_ruleset',
      'Archive beta comparison ruleset is unsupported.',
    );
  }

  const excludedResultId = requireExcludedResultId(request.excludedResultId);
  const puzzleDate = readCalendarDate(request.puzzleDate);
  if (puzzleDate === null) invalidRequest('date must be a calendar date.');
  if (puzzleDate > currentDailyDate) {
    throw new DailyNineComparisonRequestError(
      'invalid_puzzle',
      'Future Daily comparison is unavailable.',
    );
  }
  return {
    puzzleId,
    puzzleDate,
    rulesetVersion: request.rulesetVersion,
    excludedResultId,
  };
}

function requireExcludedResultId(value: string | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    invalidRequest('excludeResultId must be a valid anonymous result identity.');
  }
  return value;
}

function requirePitchNumber(value: string | null): number {
  if (value === null || !/^\d+$/.test(value)) invalidRequest('pitch must be an integer.');
  const pitchNumber = Number(value);
  if (!Number.isSafeInteger(pitchNumber)
    || pitchNumber < 1
    || pitchNumber > DAILY_AT_BAT_COUNT) {
    invalidRequest(`pitch must be between 1 and ${DAILY_AT_BAT_COUNT}.`);
  }
  return pitchNumber;
}

function readCalendarDate(value: string | null): string | null {
  if (value === null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(timestamp)
    || new Date(timestamp).toISOString().slice(0, 10) !== value) return null;
  return value;
}

function requireIsoTimestamp(value: Date): string {
  const timestamp = value.getTime();
  if (!Number.isFinite(timestamp)) {
    throw new Error('Daily Nine comparison source-read clock is invalid.');
  }
  return value.toISOString();
}

function invalidRequest(message: string): never {
  throw new DailyNineComparisonRequestError('invalid_request', message);
}
