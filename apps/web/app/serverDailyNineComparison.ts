import 'server-only';
import {
  createDailyNineComparisonService,
  type DailyNineComparisonRepository,
} from '@initial-baseball/daily';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createDailyNineComparisonReadService,
  type DailyNineAtBatComparisonReadRequest,
  type DailyNineCompletedComparisonReadRequest,
} from './dailyNineComparisonReadService';
import {
  measureDailyNineComparisonStage,
  measureDailyNineComparisonSyncStage,
  type DailyNineComparisonStageTimings,
} from './dailyNineComparisonTiming';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { dailyRuntime, getAuthoritativeDailyResultPuzzle } from './serverCanonicalRuntime';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { createSupabaseDailyNineComparisonRepository, readScorecardSources } from './supabaseDailyNineComparisonRepository';

let supabaseClient: SupabaseClient | null = null;

export function readDailyNineAtBatComparison(
  request: DailyNineAtBatComparisonReadRequest,
  timings: DailyNineComparisonStageTimings = {},
) {
  return createReadService(timings).readAtBat(request);
}

export function readDailyNineCompletedComparison(
  request: DailyNineCompletedComparisonReadRequest,
  timings: DailyNineComparisonStageTimings = {},
) {
  return createReadService(timings).readCompleted(request);
}

export function readDailyNineScorecard(
  request: DailyNineCompletedComparisonReadRequest,
  timings: DailyNineComparisonStageTimings = {},
) {
  return scorecardService(timings).readScorecard(request);
}

export function readDailyNineResults(
  request: DailyNineCompletedComparisonReadRequest,
  timings: DailyNineComparisonStageTimings = {},
) {
  return scorecardService(timings, true).readResults(request);
}

// A stalled aggregate must not hold the other one until the function expires.
// Start each deadline after publication checks, only for a paired read.
const pairedReadSignal = () => AbortSignal.timeout(5000);

function scorecardService(timings: DailyNineComparisonStageTimings, paired = false) {
  // These nine projections share one validated identity and a request-local read.
  let snapshot: ReturnType<typeof readScorecardSources> | undefined;
  return createReadService(timings, async query => {
    snapshot ??= measureDailyNineComparisonStage(timings, 'provider', () => {
      supabaseClient ??= createServerSupabaseClient();
      return readScorecardSources(supabaseClient, query, paired ? pairedReadSignal() : undefined);
    });
    const source = (await snapshot)[query.pitchNumber - 1];
    if (!source) throw new Error('Missing scorecard slot');
    return source;
  }, paired);
}

function createReadService(
  timings: DailyNineComparisonStageTimings,
  readSlot?: DailyNineComparisonRepository['readAtBat'],
  paired = false,
) {
  const timedRepository: DailyNineComparisonRepository = {
    readAtBat: readSlot ?? (query => measureDailyNineComparisonStage(
      timings,
      'provider',
      () => requestRepository(timings).readAtBat(query),
    )),
    readCompletedGames: key => measureDailyNineComparisonStage(
      timings,
      'provider',
      () => requestRepository(timings, paired).readCompletedGames(key),
    ),
  };

  return createDailyNineComparisonReadService({
    comparison: createDailyNineComparisonService(timedRepository),
    loadAuthoritativePuzzle: (puzzleDate, puzzleId) => measureDailyNineComparisonStage(
      timings,
      'puzzle',
      () => puzzleId === undefined
        ? dailyRuntime.getPublicPuzzle(puzzleDate)
        : getAuthoritativeDailyResultPuzzle(puzzleId, puzzleDate),
    ),
    getCurrentDailyDate: getPacificDailyDateString,
  });
}

function requestRepository(
  timings: DailyNineComparisonStageTimings,
  paired = false,
): DailyNineComparisonRepository {
  return measureDailyNineComparisonSyncStage(
    timings,
    'provider-setup',
    () => {
      supabaseClient ??= createServerSupabaseClient();
      return createSupabaseDailyNineComparisonRepository(supabaseClient, {
        timings, ...(paired ? { signal: pairedReadSignal() } : {}),
      });
    },
  );
}
