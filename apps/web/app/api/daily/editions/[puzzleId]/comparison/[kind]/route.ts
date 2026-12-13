import { validateIssuedDailyCalendarDate } from '@initial-baseball/daily/official-edition-identity';
import { createOfficialDailyAttemptBrowserCredential, isOfficialDailyBrowserPuzzleId } from '../../../../../../customNineAttemptBrowserCredential';
import {
  dailyNineComparisonDisabledResponse, dailyNineComparisonPrivateJson,
  isDailyNineComparisonReadApiEnabled, mapDailyNineComparisonRouteError,
} from '../../../../../../dailyNineComparisonHttp';
import { DailyNineComparisonRequestError } from '../../../../../../dailyNineComparisonReadService';
import { readOfficialDailyCompetitiveSigningKeys } from '../../../../../../officialDailyCompetitiveSigningKeys';
import { isOfficialDailyEditionCompetitiveForPuzzle } from '../../../../../../serverOfficialDailyEditionChoice';
import { getPacificDailyDateString } from '../../../../../../getPacificDailyDateString';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ puzzleId: string; kind: string }> };

export async function GET(request: Request, context: Context) {
  const { puzzleId, kind } = await context.params;
  if (!isDailyNineComparisonReadApiEnabled() || !isOfficialDailyEditionCompetitiveForPuzzle(puzzleId)) {
    return dailyNineComparisonDisabledResponse();
  }
  if (!isOfficialDailyBrowserPuzzleId(puzzleId) || (kind !== 'at-bat' && kind !== 'completed')) {
    return dailyNineComparisonDisabledResponse();
  }
  const url = new URL(request.url);
  const query = url.searchParams;
  const date = query.get('date');
  const pitch = query.get('pitch');
  const pitchNumber = pitch === null ? NaN : Number(pitch);
  try {
    const expected = kind === 'at-bat' ? ['date', 'pitch', 'ruleset'] : ['date', 'ruleset'];
    if (url.protocol !== 'https:' || [...query.keys()].sort().join(',') !== expected.join(',')
      || date === null || query.get('ruleset') !== 'points-v4'
      || (kind === 'at-bat' && (pitch === null || !/^[1-9]$/.test(pitch)))) {
      throw new DailyNineComparisonRequestError('invalid_request', 'Invalid comparison request.');
    }
    try { validateIssuedDailyCalendarDate(date); } catch {
      throw new DailyNineComparisonRequestError('invalid_request', 'Invalid comparison date.');
    }
    if (date > getPacificDailyDateString()) return dailyNineComparisonDisabledResponse();
    const { active, legacy } = readOfficialDailyCompetitiveSigningKeys();
    const identity = createOfficialDailyAttemptBrowserCredential(active, legacy)
      .inspect(request.headers.get('cookie'), puzzleId);
    if (identity.kind !== 'valid') return dailyNineComparisonDisabledResponse();
    const { readOfficialDailyComparison } = await import('../../../../../../serverOfficialDailyComparison');
    const base = { puzzleId, puzzleDate: date, browserKey: identity.browserKeyDigest };
    return dailyNineComparisonPrivateJson(await readOfficialDailyComparison(kind === 'at-bat'
      ? { ...base, kind, pitchNumber } : { ...base, kind }));
  } catch (error) {
    return mapDailyNineComparisonRouteError(error);
  }
}
