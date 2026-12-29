import {
  dailyNineComparisonDisabledResponse,
  dailyNineComparisonPrivateJson,
  isDailyNineComparisonReadApiEnabled,
  mapDailyNineComparisonRouteError,
  withDailyNineComparisonTiming,
} from '../../../../dailyNineComparisonHttp';
import {
  measureDailyNineComparisonStage,
  type DailyNineComparisonStageTimings,
} from '../../../../dailyNineComparisonTiming';

export async function GET(request: Request) {
  const startedAt = Date.now();
  const stageTimings: DailyNineComparisonStageTimings = {};

  if (!isDailyNineComparisonReadApiEnabled()) {
    return withDailyNineComparisonTiming(
      dailyNineComparisonDisabledResponse(),
      startedAt,
      'at-bat',
      stageTimings,
    );
  }

  const search = new URL(request.url).searchParams;
  try {
    const server = await measureDailyNineComparisonStage(
      stageTimings,
      'compose',
      () => import('../../../../serverDailyNineComparison'),
    );
    const identity = {
      puzzleId: search.get('puzzleId'),
      puzzleDate: search.get('date'),
      rulesetVersion: search.get('ruleset'),
      excludedResultId: search.get('excludeResultId'),
    };
    const result = search.get('pitch') === 'all'
      ? search.get('include') === 'completed'
        ? await server.readDailyNineResults(identity, stageTimings)
        : await server.readDailyNineScorecard(identity, stageTimings)
      : await server.readDailyNineAtBatComparison({ ...identity, pitchNumber: search.get('pitch') }, stageTimings);
    return withDailyNineComparisonTiming(
      dailyNineComparisonPrivateJson(result),
      startedAt,
      'at-bat',
      stageTimings,
    );
  } catch (error) {
    return withDailyNineComparisonTiming(
      mapDailyNineComparisonRouteError(error),
      startedAt,
      'at-bat',
      stageTimings,
    );
  }
}
