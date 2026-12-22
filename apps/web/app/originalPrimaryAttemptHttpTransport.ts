import { validateIssuedDailyCalendarDate } from '@initial-baseball/daily/official-edition-identity';
import { isOriginalPrimaryPuzzleId } from './originalPrimaryReplayIdentity';
import type { DailyResolutionRequest } from './dailyRuntimeContracts';
import { restoreCompetitiveScorecard } from './restoreCompetitiveScorecard';
import { OfficialDailyEditionHttpError, validateOfficialDailyEditionHintsResponse, validateOfficialDailyEditionResolutionResponse } from './officialDailyEditionHttpTransport';

type Fetch = (path: string, options: RequestInit) => Promise<Response>;
const validToken = (token: string) => typeof token === 'string' &&
  token.startsWith('original-primary-attempt-proof-v1.') && token.length <= 16384;

function invalid(): never { throw new OfficialDailyEditionHttpError('invalid_request'); }
function validateToken(token: string) { if (!validToken(token)) invalid(); }
function validateBundle(bundle: { checkpoints: Array<{ progressionToken: string }> } | null) {
  for (const point of bundle?.checkpoints ?? []) validateToken(point.progressionToken);
}

/** Separate exact-ID browser transport. Never falls back to legacy resolution.
 * A 404 on a read-only scorecard is distinct from network/Auth/validation failure.
 * Once a start has been attempted, callers must restore or retry this path. */
export function createOriginalPrimaryAttemptHttpTransport(puzzleId: string, fetcher: Fetch = fetch) {
  const date = puzzleId.slice(6,16);
  if (!isOriginalPrimaryPuzzleId(date,puzzleId)) invalid();
  try { validateIssuedDailyCalendarDate(date); } catch { invalid(); }
  const base = '/api/daily/original/' + puzzleId + '/';
  async function post(action: string, body: object) {
    try {
      return await fetcher(base+action, { method:'POST', credentials:'same-origin', cache:'no-store',
        redirect:'error', headers:{'content-type':'application/json'}, body:JSON.stringify(body) });
    } catch { throw new OfficialDailyEditionHttpError('unavailable'); }
  }
  async function json(response: Response): Promise<unknown> {
    if (!response.ok) throw new OfficialDailyEditionHttpError(response.status===404?'not_found':
      response.status>=400 && response.status<500?'invalid_request':'unavailable');
    try { return await response.json(); }
    catch { throw new OfficialDailyEditionHttpError('invalid_response'); }
  }
  async function card(response: Response) {
    const restored = restoreCompetitiveScorecard(await json(response), puzzleId, date, true);
    if (restored.status === 'active') {
      validateToken(restored.bootstrap.progressionToken);
      validateBundle(restored.bootstrap.hintBundle);
    }
    return restored;
  }
  return {
    async scorecard() {
      const response = await post('scorecard',{date});
      if (response.status===404) return null;
      return card(response);
    },
    async bootstrap() {
      let response=await post('bootstrap',{date});
      if (response.status===428) {
        const challenge=await response.json() as unknown;
        if (!challenge || typeof challenge!=='object' || Array.isArray(challenge) ||
          Object.keys(challenge).join(',')!=='error' || !('error' in challenge) ||
          challenge.error!=='cookie_required') throw new OfficialDailyEditionHttpError('invalid_response');
        response=await post('bootstrap',{date});
      }
      return card(response);
    },
    async hints(progressionToken: string) {
      validateToken(progressionToken);
      const result=validateOfficialDailyEditionHintsResponse(await json(await post('hints',{progressionToken})),true);
      validateBundle(result.hintBundle);
      return result;
    },
    async resolve(request: DailyResolutionRequest) {
      validateToken(request.progressionToken);
      const body=request.giveUp===true ? {progressionToken:request.progressionToken,giveUp:true}
        : {progressionToken:request.progressionToken,submittedPlayerId:request.submittedPlayerId};
      if (body.giveUp!==true && (typeof body.submittedPlayerId!=='string' ||
        body.submittedPlayerId.length<1 || body.submittedPlayerId.length>100)) invalid();
      const result=validateOfficialDailyEditionResolutionResponse(await json(await post('resolve',body)),true);
      validateToken(result.progressionToken);
      validateBundle(result.hintBundle);
      return result;
    },
  };
}
