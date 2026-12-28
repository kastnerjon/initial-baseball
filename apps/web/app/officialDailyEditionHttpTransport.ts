import { cardHeader, extraFields, validCardFields } from './playerCardTransport';
import { isOfficialDailyOccurrenceId, validateIssuedDailyCalendarDate } from '@initial-baseball/daily/official-edition-identity';
import { POINTS_V4_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import type {
  DailyBootstrap,
  DailyHintBundle,
  DailyHintBundleResponse,
  DailyHintResponse,
  DailyResolutionRequest,
  DailyResolutionResponse,
} from './dailyRuntimeContracts';

type PostJson = (path: string, body: Record<string, unknown>) => Promise<unknown>;
type GetJson = (path: string) => Promise<unknown>;

const EDITION_PREFIX = 'daily-ed-v1-';

const HINT_TYPES = new Set(['main_decade', 'teams', 'position', 'stats']);
const RESULTS = new Set(['triple', 'double', 'single', 'walk']);
const HITTER_FIELDS = new Set(['bwar', 'hr', 'rbi', 'ba', 'obp', 'slg', 'ops', 'sb']);
const PITCHER_FIELDS = new Set(['bwar', 'w', 'l', 'era', 'whip', 'k', 'sv', 'ip']);

export class OfficialDailyEditionHttpError extends Error {
  constructor(readonly kind: 'not_found' | 'invalid_request' | 'unavailable' | 'invalid_response') {
    super('Official Daily edition request failed.');
    this.name = 'OfficialDailyEditionHttpError';
  }
}

function incompatible(): never {
  throw new Error('Official Daily edition response is incompatible.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

/** Accept only public, declarative hint settings; no nested answers or future hint blobs. */
function validatePublicHintConfig(value: unknown): boolean {
  return Array.isArray(value) && value.length === 4
    && value.every((slot, index) => isRecord(slot)
      && hasKeys(slot, ['slot', 'result', 'hintType', 'displayLabel'])
      && slot.slot === index + 1
      && RESULTS.has(slot.result as string)
      && HINT_TYPES.has(slot.hintType as string)
      && typeof slot.displayLabel === 'string' && slot.displayLabel.length > 0
      && slot.displayLabel.length <= 120);
}

function validateStatFields(value: unknown, allowed: Set<string>): boolean {
  return Array.isArray(value) && value.length <= 8
    && value.every(field => typeof field === 'string' && allowed.has(field));
}

function validatePublicStatsHintConfig(value: unknown): boolean {
  return isRecord(value) && hasKeys(value, ['hitter', 'pitcher'])
    && validateStatFields(value.hitter, HITTER_FIELDS)
    && validateStatFields(value.pitcher, PITCHER_FIELDS);
}

function validateSingleHint(value: unknown): value is DailyHintResponse {
  if (!isRecord(value) || !hasKeys(value, ['hint', 'progressionToken'])
      || typeof value.progressionToken !== 'string' || value.progressionToken.length === 0
      || value.progressionToken.length > 4096 || !isRecord(value.hint)
      || !hasKeys(value.hint, ['hintType', 'hintLabel', 'hintValue'])) return false;
  return HINT_TYPES.has(value.hint.hintType as string)
    && typeof value.hint.hintLabel === 'string' && value.hint.hintLabel.length > 0
    && value.hint.hintLabel.length <= 120
    && typeof value.hint.hintValue === 'string' && value.hint.hintValue.length > 0
    && value.hint.hintValue.length <= 4096;
}

/**
 * Same current-at-bat four-hint/checkpoint contract as production Primary
 * Daily. Only the active pitch's hints may be present; strict shapes reject
 * answer IDs, nested future-batter hints and additional token fields.
 */
function validateCurrentBatterBundle(value: unknown): value is DailyHintBundle {
  if (!isRecord(value)
      || !hasKeys(value, ['pitchNumber', 'revealedCount', 'hints', 'checkpoints'])
      || !Number.isSafeInteger(value.pitchNumber)
      || (value.pitchNumber as number) < 1 || (value.pitchNumber as number) > 9
      || !Number.isInteger(value.revealedCount)
      || (value.revealedCount as number) < 0 || (value.revealedCount as number) > 4
      || !Array.isArray(value.hints) || value.hints.length !== 4
      || !Array.isArray(value.checkpoints)
      || value.checkpoints.length !== 4 - (value.revealedCount as number)) {
    return false;
  }
  return value.hints.every((hint, index) =>
    isRecord(hint) && hasKeys(hint, ['slot', 'hintType', 'hintLabel', 'hintValue'])
    && hint.slot === index + 1
    && HINT_TYPES.has(hint.hintType as string)
    && typeof hint.hintLabel === 'string' && hint.hintLabel.length > 0
    && hint.hintLabel.length <= 120
    && typeof hint.hintValue === 'string' && hint.hintValue.length > 0
    && hint.hintValue.length <= 4096)
    && value.checkpoints.every((checkpoint, index) =>
      isRecord(checkpoint) && hasKeys(checkpoint, ['revealedCount', 'progressionToken'])
      && checkpoint.revealedCount === (value.revealedCount as number) + index + 1
      && typeof checkpoint.progressionToken === 'string'
      && checkpoint.progressionToken.length > 0
      && checkpoint.progressionToken.length <= 4096);
}

const HITTER_DISPLAY_FIELDS = ['AB', 'H', 'HR', 'BA', 'R', 'RBI', 'SB', 'OBP', 'SLG', 'OPS'] as const;
const PITCHER_DISPLAY_FIELDS = ['W', 'L', 'SV', 'ERA', 'WHIP', 'K', 'IP'] as const;

function validatePublicResult(value: unknown): boolean {
  if (!isRecord(value) || !Number.isInteger(value.revealedCount)
      || (value.revealedCount as number) < 0 || (value.revealedCount as number) > 4) return false;
  if (value.kind === 'incorrect') {
    return hasKeys(value, ['kind', 'revealedCount', 'strikeCount', 'remainingStrikes'])
      && Number.isInteger(value.strikeCount) && (value.strikeCount as number) >= 1
      && (value.strikeCount as number) <= 2
      && Number.isInteger(value.remainingStrikes) && (value.remainingStrikes as number) >= 1
      && (value.remainingStrikes as number) <= 2;
  }
  if (value.kind === 'correct') {
    return hasKeys(value, ['kind', 'revealedCount', 'outcome', 'source'])
      && ['HR', '3B', '2B', '1B', 'BB'].includes(value.outcome as string)
      && (value.source === 'initials'
        || (Number.isInteger(value.source) && (value.source as number) >= 1
          && (value.source as number) <= 4));
  }
  return value.kind === 'strikeout'
    && hasKeys(value, ['kind', 'revealedCount', 'strikeCount', 'outcome', 'source'])
    && value.outcome === 'K' && value.source === 'strikeout'
    && Number.isInteger(value.strikeCount) && (value.strikeCount as number) >= 1
    && (value.strikeCount as number) <= 3;
}

function publicTeamIds(value: unknown): boolean {
  return Array.isArray(value) && value.length <= 50
    && value.every(id => typeof id === 'string' && id.length > 0 && id.length <= 64);
}

function validateStatLines(value: unknown): boolean {
  return Array.isArray(value) && value.length <= 2
    && value.every(line => {
      if (!isRecord(line) || !hasKeys(line, ['kind', 'stats'])
          || !isRecord(line.stats)) return false;
      const allowed = line.kind === 'hitter' ? HITTER_DISPLAY_FIELDS
        : line.kind === 'pitcher' ? PITCHER_DISPLAY_FIELDS : null;
      if (!allowed) return false;
      const extra = line.kind === 'hitter' ? extraFields.hitter : extraFields.pitcher;
      const stats = line.stats;
      if (!hasKeys(stats, allowed) && !(hasKeys(stats, [...allowed, ...extra])
        && extra.every(field => stats[field] === '—'
          || (Number.isSafeInteger(stats[field]) && Number(stats[field]) >= 0)))) return false;
      return Object.values(line.stats).every(stat =>
        (typeof stat === 'number' && Number.isFinite(stat))
        || (typeof stat === 'string'
          && (stat === '—' || /^-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/.test(stat))));
    });
}

function validatePeak(value: unknown): boolean {
  return value === null || (isRecord(value) && hasKeys(value, ['season', 'value'])
    && Number.isSafeInteger(value.season) && (value.season as number) > 0
    && Number.isSafeInteger(value.value) && (value.value as number) >= 0);
}

function validatePublicReveal(value: unknown): boolean {
  if (!isRecord(value)
      || !hasKeys(value, ['playerId', 'displayName', 'playerType', 'primaryPosition',
        'yearsPlayedDisplay', 'teamIds', 'career', 'seasons',
        ...(Object.hasOwn(value, 'highlights') ? ['hallOfFame', 'highlights'] : [])])
      || !validCardFields(value)
      || typeof value.playerId !== 'string' || !value.playerId.startsWith('ibp_')
      || typeof value.displayName !== 'string' || value.displayName.length === 0
      || value.displayName.length > 180
      || !['hitter', 'pitcher', 'two-way'].includes(value.playerType as string)
      || (value.primaryPosition !== null && typeof value.primaryPosition !== 'string')
      || typeof value.yearsPlayedDisplay !== 'string'
      || !publicTeamIds(value.teamIds)
      || !isRecord(value.career)
      || !Array.isArray(value.seasons) || value.seasons.length > 200) return false;
  const career = value.career;
  if (!validateStatLines(career.lines)
      || !(hasKeys(career, ['lines']) || hasKeys(career, ['lines', 'regularSeasonPeaks']))) {
    return false;
  }
  if (Object.hasOwn(career, 'regularSeasonPeaks')) {
    const peaks = career.regularSeasonPeaks;
    if (!isRecord(peaks) || !hasKeys(peaks, ['homeRuns', 'strikeouts'])
        || !validatePeak(peaks.homeRuns) || !validatePeak(peaks.strikeouts)) return false;
  }
  return value.seasons.every(season => isRecord(season)
    && hasKeys(season, ['season', 'teamIds', 'lines'])
    && Number.isSafeInteger(season.season) && (season.season as number) > 0
    && publicTeamIds(season.teamIds) && validateStatLines(season.lines));
}

export function validateOfficialDailyPublicPuzzle(puzzle: unknown, puzzleId: string, date: string): DailyBootstrap['puzzle'] {
  if (!isRecord(puzzle)
      || !hasKeys(puzzle, ['id', 'puzzleNumber', 'puzzleDate', 'status', 'hintConfig', 'statsHintConfig', 'pitches'])
      || puzzle.id !== puzzleId || puzzle.puzzleDate !== date
      || !Number.isSafeInteger(puzzle.puzzleNumber)
      || (puzzle.puzzleNumber as number) < 1
      || (puzzle.status !== 'published' && puzzle.status !== 'archived')
      || !validatePublicHintConfig(puzzle.hintConfig)
      || !validatePublicStatsHintConfig(puzzle.statsHintConfig)
      || !Array.isArray(puzzle.pitches) || puzzle.pitches.length !== 9
      || !puzzle.pitches.every((pitch: unknown, index: number) =>
        isRecord(pitch) && hasKeys(pitch, ['pitchNumber', 'initials'])
          && pitch.pitchNumber === index + 1 && typeof pitch.initials === 'string')) incompatible();
  return puzzle as DailyBootstrap['puzzle'];
}

/** Strict public-only contract used before both HTTP returns and SSR client-prop serialization. */
export function validateOfficialDailyEditionBootstrap(
  value: unknown, puzzleId: string, date: string, allowResumedAtBat = false,
): DailyBootstrap {
  if (!isRecord(value)
      || !hasKeys(value, ['rulesetVersion', 'puzzle', 'progressionToken', 'hintBundle'])
      || value.rulesetVersion !== POINTS_V4_DAILY_RULESET_VERSION
      || typeof value.progressionToken !== 'string'
      || value.progressionToken.length === 0 || value.progressionToken.length > 4096
      || !validateCurrentBatterBundle(value.hintBundle)
      || (!allowResumedAtBat && (value.hintBundle.pitchNumber !== 1 || value.hintBundle.revealedCount !== 0))) {
    incompatible();
  }
  validateOfficialDailyPublicPuzzle(value.puzzle, puzzleId, date);
  return value as DailyBootstrap;
}

function validProgressionToken(value: string): void {
  if (typeof value !== 'string' || value.length < 1 || value.length > 4096) incompatible();
}

/** Keep HTTP status and transport failures typed without exposing server error details. */
async function requestEditionJson(
  path: string,
  body?: Record<string, unknown>,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(path, body === undefined
      ? { credentials: 'same-origin' }
      : {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json', ...(path.endsWith('/resolve') ? cardHeader : {}) },
          body: JSON.stringify(body),
        });
  } catch {
    throw new OfficialDailyEditionHttpError('unavailable');
  }
  if (!response.ok) {
    const kind = response.status === 404 ? 'not_found'
      : response.status >= 400 && response.status < 500 ? 'invalid_request'
        : 'unavailable';
    throw new OfficialDailyEditionHttpError(kind);
  }
  try {
    return await response.json() as unknown;
  } catch {
    throw new OfficialDailyEditionHttpError('invalid_response');
  }
}

/** Shared strict parser; the competitive endpoint cannot return untrusted hints or future answers. */
export function validateOfficialDailyEditionHintsResponse(value: unknown): DailyHintBundleResponse {
  if (!isRecord(value) || !hasKeys(value, ['hintBundle'])
      || !validateCurrentBatterBundle(value.hintBundle)) incompatible();
  return value as DailyHintBundleResponse;
}

/** Same public-only resolution schema for practice and signed competitive play. */
export function validateOfficialDailyEditionResolutionResponse(value: unknown): DailyResolutionResponse {
  if (!isRecord(value) || !hasKeys(value, ['result', 'reveal', 'progressionToken', 'hintBundle'])
      || typeof value.progressionToken !== 'string'
      || value.progressionToken.length === 0 || value.progressionToken.length > 4096
      || !validatePublicResult(value.result)
      || (isRecord(value.result) && (value.result.kind === 'incorrect'
        ? value.reveal !== null : !validatePublicReveal(value.reveal)))
      || (value.hintBundle !== null && !validateCurrentBatterBundle(value.hintBundle))) {
    incompatible();
  }
  return value as DailyResolutionResponse;
}

const defaultGetJson: GetJson = path => requestEditionJson(path);
const defaultPostJson: PostJson = (path, body) => requestEditionJson(path, body);

/**
 * Source-only browser transport for one immutable official Daily occurrence.
 * A dedicated instance is bound to the exact ID and never falls back to
 * /api/daily endpoints. No competitive score submission is provided here.
 */
export function createOfficialDailyEditionHttpTransport(
  puzzleId: string,
  getJson: GetJson = defaultGetJson,
  postJson: PostJson = defaultPostJson,
) {
  if (typeof puzzleId !== 'string' || !puzzleId.startsWith(EDITION_PREFIX)
      || !isOfficialDailyOccurrenceId(puzzleId.slice(EDITION_PREFIX.length))) {
    incompatible();
  }
  const path = `/api/daily/editions/${puzzleId}/`;
  const post = (action: 'hint' | 'hints' | 'resolve', body: Record<string, unknown>) =>
    postJson(path + action, body);

  return {
    async bootstrap(date: string): Promise<DailyBootstrap> {
      try { validateIssuedDailyCalendarDate(date); } catch { incompatible(); }
      const value = await getJson(path + 'bootstrap?date=' + encodeURIComponent(date));
      return validateOfficialDailyEditionBootstrap(value, puzzleId, date);
    },
    async hint(progressionToken: string): Promise<DailyHintResponse> {
      validProgressionToken(progressionToken);
      const value = await post('hint', { progressionToken });
      if (!validateSingleHint(value)) incompatible();
      return value;
    },
    async hints(progressionToken: string): Promise<DailyHintBundleResponse> {
      validProgressionToken(progressionToken);
      const value = await post('hints', { progressionToken });
      return validateOfficialDailyEditionHintsResponse(value);
    },
    async resolve(request: DailyResolutionRequest): Promise<DailyResolutionResponse> {
      validProgressionToken(request.progressionToken);
      const body = request.giveUp === true
        ? { progressionToken: request.progressionToken, giveUp: true }
        : { progressionToken: request.progressionToken, submittedPlayerId: request.submittedPlayerId };
      if (body.giveUp !== true
          && (typeof body.submittedPlayerId !== 'string'
            || body.submittedPlayerId.length === 0 || body.submittedPlayerId.length > 100)) {
        incompatible();
      }
      const value = await post('resolve', body);
      return validateOfficialDailyEditionResolutionResponse(value);
    },
  };
}
