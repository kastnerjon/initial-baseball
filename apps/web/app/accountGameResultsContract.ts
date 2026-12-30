import { decodeCustomCompetitiveSnapshot, type CustomCompetitiveSnapshot } from './customCompetitiveSnapshot';
import { getDailyAtBatPoints, normalizeDailyTerminalAtBat } from '@initial-baseball/engine';
import { parseCustomLineupTitle, type DailyCompletedAtBat } from '@initial-baseball/shared';

const ATTEMPT = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
export const ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const ACCOUNT_RESULTS_PAGE_SIZE = 50;
type ResultSource = 'primary_signed' | 'custom_v2';
export type AccountGameResult = Readonly<{
  resultKey: string;
  lineupId: string;
  lineupTitle: string;
  lineupNumber: number | null;
  lineupDate: string | null;
  rulesetVersion: 'points-v4';
  recordedAt: string;
  points: number;
  maximumPoints: number;
  lineupLength: number;
  strikeouts: number;
  populationAdmitted: boolean;
  rank?: { place: number; total: number };
  strikeLimit: 1 | 2 | 3;
  atBats: readonly (DailyCompletedAtBat & { score: number })[];
}>;
export type EraStats = { decade: string; ab: number; points: number; guessed: number };
export const ERA_RANK_MIN_AB = 10;
export type AccountGameInsights = {
  avgPercentile: number | null;
  comparedGames: number;
  eras: EraStats[];
};
export type AccountGameStats = Readonly<{
  insights?: AccountGameInsights;
  games: number; points: number; maximumPoints: number; atBats: number; strikeouts: number;
}>;
export type AccountGameResultsPage = Readonly<{
  results: readonly AccountGameResult[];
  nextCursor: string | null;
  stats: AccountGameStats;
}>;
export const EMPTY_ACCOUNT_GAME_STATS: AccountGameStats = {
  games: 0, points: 0, maximumPoints: 0, atBats: 0, strikeouts: 0,
};

export function validResultId(source: unknown, id: unknown): source is ResultSource {
  return typeof id === 'string' && (source === 'custom_v2' ? ATTEMPT.test(id)
    : source === 'primary_signed' && id.startsWith('primary-signed-') && ATTEMPT.test(id.slice(15)));
}
export function validRecordedAt(value: unknown): value is string {
  return typeof value === 'string' && TIMESTAMP.test(value) && Number.isFinite(Date.parse(value));
}
export function isValidAccountResultsCursor(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 150) return false;
  const parts = value.split('|');
  return parts.length === 3 && validRecordedAt(parts[0]) && validResultId(parts[1], parts[2]);
}
function validDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value + 'T00:00:00Z'))
    && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
}
export function resultRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
export function resultNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value)) return Number(value);
  return Number.NaN;
}
function integer(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}
function halfPoints(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value * 2) && value >= 0 && value <= max;
}
export function decodeAccountGameResult(value: unknown): AccountGameResult | null {
  if (!resultRecord(value)) return null;
  const { resultKey, lineupId, lineupTitle, lineupNumber, lineupDate, rulesetVersion, recordedAt,
    points, maximumPoints, lineupLength, strikeouts, populationAdmitted, strikeLimit, atBats } = value;
  if (typeof resultKey !== 'string') return null;
  const parts = resultKey.split(':');
  const source = parts[0];
  if (parts.length !== 2 || !validResultId(source, parts[1]) || !validRecordedAt(recordedAt)
    || typeof lineupId !== 'string' || rulesetVersion !== 'points-v4'
    || typeof populationAdmitted !== 'boolean' || !integer(lineupLength, 1, 10)
    || maximumPoints !== 4 * lineupLength || !halfPoints(points, maximumPoints)
    || !integer(strikeouts, 0, lineupLength) || (strikeLimit !== 1 && strikeLimit !== 2 && strikeLimit !== 3)
    || !Array.isArray(atBats) || atBats.length !== lineupLength) return null;
  if (source === 'primary_signed') {
    if (!validDate(lineupDate) || lineupLength !== 9 || lineupTitle !== 'Daily Nine'
      || !integer(lineupNumber, 1) || strikeLimit !== 3
      || !new RegExp('^daily-' + lineupDate + '-editorial-[a-f0-9]{8}$').test(lineupId)) return null;
  } else if (lineupDate !== null || lineupNumber !== null || !lineupId.startsWith('custom-lineup-v2-')
    || !ATTEMPT.test(lineupId.slice(17))
    || typeof lineupTitle !== 'string' || !parseCustomLineupTitle(lineupTitle).ok) return null;
  let rank: AccountGameResult['rank'];
  if (value.rank != null) {
    if (!populationAdmitted || !resultRecord(value.rank) || !integer(value.rank.total, 2)
      || !integer(value.rank.place, 1, value.rank.total)) return null;
    rank = { place: value.rank.place, total: value.rank.total };
  }
  const facts: (DailyCompletedAtBat & { score: number })[] = [];
  for (const [index, fact] of atBats.entries()) {
    if (!resultRecord(fact) || typeof fact.initials !== 'string' || !fact.initials.trim() || fact.initials.length > 32) return null;
    const normalized = normalizeDailyTerminalAtBat(fact, { pitchNumber: index + 1, initials: fact.initials }, strikeLimit);
    if (!normalized.ok) return null;
    const atBat = normalized.atBat;
    facts.push({ ...atBat, score: getDailyAtBatPoints({ ...atBat, rulesetVersion }) });
  }
  if (facts.reduce((sum, fact) => sum + fact.score, 0) !== points
    || facts.filter(fact => fact.outcome === 'K').length !== strikeouts) return null;
  return { resultKey, lineupId, lineupTitle: lineupTitle as string, lineupNumber: lineupNumber as number | null,
    lineupDate: lineupDate as string | null, rulesetVersion, recordedAt, points, maximumPoints,
    lineupLength, strikeouts, populationAdmitted, strikeLimit, atBats: facts, ...(rank ? { rank } : {}) };
}
export function decodeEraStats(value: unknown): EraStats | null {
  if (!resultRecord(value)) return null;
  const { decade, ab, points, guessed } = value;
  if (typeof decade !== 'string' || !/^(?:18|19|20)\d0s$/.test(decade)
    || !integer(ab, 1) || !integer(guessed, 0, ab)
    || !halfPoints(points, guessed * 4) || points < guessed * 0.5) return null;
  return { decade, ab, points, guessed };
}
function decodeInsights(value: unknown, stats: AccountGameStats): AccountGameInsights | null {
  if (!resultRecord(value)) return null;
  const { avgPercentile, comparedGames, eras } = value;
  if (!integer(comparedGames, 0, stats.games) || !Array.isArray(eras)
    || (comparedGames === 0 ? avgPercentile !== null
      : typeof avgPercentile !== 'number' || !Number.isFinite(avgPercentile)
        || avgPercentile < 0 || avgPercentile > 100)) return null;
  const rows: EraStats[] = [];
  let ab = 0, points = 0, guessed = 0;
  for (const era of eras) {
    const row = decodeEraStats(era);
    if (!row || rows.some(other => other.decade === row.decade)) return null;
    ab += row.ab;
    points += row.points;
    guessed += row.guessed;
    rows.push(row);
  }
  // Some historical at-bats may not have an identifiable decade.
  if (ab > stats.atBats || points > stats.points || guessed > stats.atBats - stats.strikeouts
    || ab - guessed > stats.strikeouts) return null;
  rows.sort((a, b) => Number(b.ab >= ERA_RANK_MIN_AB) - Number(a.ab >= ERA_RANK_MIN_AB)
    || b.points / b.ab - a.points / a.ab || b.ab - a.ab || b.decade.localeCompare(a.decade));
  return { avgPercentile: avgPercentile as number | null, comparedGames, eras: rows };
}
export function decodeAccountGameStats(value: unknown): AccountGameStats | null {
  if (!resultRecord(value)) return null;
  const { games, points, maximumPoints, atBats, strikeouts } = value;
  if (!integer(games, 0) || !integer(atBats, games, games * 10) || maximumPoints !== atBats * 4
    || !halfPoints(points, maximumPoints) || !integer(strikeouts, 0, atBats)) return null;
  const stats = { games, points, maximumPoints, atBats, strikeouts };
  if (value.insights === undefined) return stats;
  const insights = decodeInsights(value.insights, stats);
  return insights ? { ...stats, insights } : null;
}
export function decodeAccountGameResultsPage(value: unknown): AccountGameResultsPage | null {
  if (!resultRecord(value) || !Array.isArray(value.results) || value.results.length > ACCOUNT_RESULTS_PAGE_SIZE
    || (value.nextCursor !== null && (!isValidAccountResultsCursor(value.nextCursor)
      || value.results.length !== ACCOUNT_RESULTS_PAGE_SIZE))) return null;
  const stats = decodeAccountGameStats(value.stats);
  const results: AccountGameResult[] = [];
  for (const item of value.results) {
    const decoded = decodeAccountGameResult(item);
    if (!decoded) return null;
    results.push(decoded);
  }
  if (!stats || stats.games < results.length || new Set(results.map(item => item.resultKey)).size !== results.length) return null;
  return { results, stats, nextCursor: value.nextCursor as string | null };
}

/** Exact immutable lineup identity, not a date-only or roster selector. */
export function isAccountResultLineupId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.startsWith('custom-lineup-v2-')) return ATTEMPT.test(value.slice(17));
  const match = /^daily-(\d{4}-\d{2}-\d{2})-editorial-[a-f0-9]{8}$/.exec(value);
  return match !== null && validDate(match[1]);
}

export type AccountCompletedDetails = Readonly<{ resolvedNames: readonly string[] | null; customSnapshot: CustomCompetitiveSnapshot | null }>;

export type PrimaryAccountCheckpointStatus = Readonly<{
  kind: 'active' | 'terminal' | 'expired'; attemptId: string; revision: number;
}>;
export type AccountLineupContext = Readonly<{
  accountId: string | null;
  saveScope: string;
  result: AccountGameResult | null;
  completedDetails?: AccountCompletedDetails;
  primaryContinuityEnabled?: true;
  primaryCheckpoint?: PrimaryAccountCheckpointStatus;
  customCheckpoint?: Readonly<{attemptId:string;revision:number}>;
}>;
export const GUEST_LINEUP_CONTEXT: AccountLineupContext = { accountId: null, saveScope: 'guest', result: null };

export function decodeAccountLineupContext(value: unknown, lineupId: string): AccountLineupContext | null {
  if (!resultRecord(value) || !isAccountResultLineupId(lineupId)) return null;
  if (value.accountId === null) return value.saveScope === 'guest' && value.result === null && value.completedDetails === undefined && value.primaryCheckpoint === undefined && value.primaryContinuityEnabled === undefined && value.customCheckpoint === undefined ? GUEST_LINEUP_CONTEXT : null;
  if (typeof value.accountId !== 'string' || !ACCOUNT_ID.test(value.accountId)
    || typeof value.saveScope !== 'string' || !/^[a-f0-9]{64}$/.test(value.saveScope)) return null;
  const result = value.result === null ? null : decodeAccountGameResult(value.result);
  if (value.result !== null && (result === null || result.lineupId !== lineupId)) return null;
  let completedDetails: AccountCompletedDetails | undefined;
  if (value.completedDetails !== undefined) {
    const details = value.completedDetails;
    if (!result || !resultRecord(details) || (details.resolvedNames !== null && (!Array.isArray(details.resolvedNames)
      || details.resolvedNames.length !== result.lineupLength || !details.resolvedNames.every(name =>
        typeof name === 'string' && name.trim().length > 0 && name.length <= 200)))) return null;
    try {
      const customSnapshot = details.customSnapshot === null ? null : decodeCustomCompetitiveSnapshot(details.customSnapshot);
      if (customSnapshot && (result.lineupDate !== null || !result.populationAdmitted
        || customSnapshot.atBatCount !== result.lineupLength || customSnapshot.ownPoints !== result.points)) return null;
      completedDetails = { resolvedNames: details.resolvedNames as readonly string[] | null, customSnapshot };
    } catch { return null; }
  }
  if (value.primaryContinuityEnabled !== undefined && (value.primaryContinuityEnabled !== true || !lineupId.startsWith('daily-'))) return null;
  let primaryCheckpoint: PrimaryAccountCheckpointStatus | undefined;
  if (value.primaryCheckpoint !== undefined) {
    const p = value.primaryCheckpoint;
    if (result !== null || !lineupId.startsWith('daily-') || !resultRecord(p)
      || Object.keys(p).length !== 3 || (p.kind !== 'active' && p.kind !== 'terminal' && p.kind !== 'expired')
      || typeof p.attemptId !== 'string' || !ATTEMPT.test(p.attemptId)
      || !integer(p.revision,p.kind === 'terminal' ? 9 : 1,27)) return null;
    primaryCheckpoint = { kind:p.kind,attemptId:p.attemptId,revision:p.revision };
  }
  let customCheckpoint: AccountLineupContext['customCheckpoint'];
  if (value.customCheckpoint !== undefined) {
    const c=value.customCheckpoint;
    if (result !== null || !lineupId.startsWith('custom-lineup-v2-') || !resultRecord(c)
      || Object.keys(c).length!==2 || typeof c.attemptId!=='string' || !ATTEMPT.test(c.attemptId)
      || !integer(c.revision,0)) return null;
    customCheckpoint={attemptId:c.attemptId,revision:c.revision};
  }
  return { accountId: value.accountId, saveScope: value.saveScope, result, ...(completedDetails === undefined ? {} : { completedDetails }),
    ...(value.primaryContinuityEnabled === true ? {primaryContinuityEnabled:true as const} : {}), ...(primaryCheckpoint === undefined ? {} : { primaryCheckpoint }), ...(customCheckpoint === undefined ? {} : {customCheckpoint}) };
}
