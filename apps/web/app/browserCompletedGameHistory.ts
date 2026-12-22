import {
  applyDailyOutcomeForRuleset, createDailyPointsSummary, normalizeDailyTerminalAtBat,
  type DailyRulesetEngineState,
} from '@initial-baseball/engine';
import {
  CLASSIC_DAILY_RULESET_VERSION, DEFAULT_DAILY_BASE_STATE, DEFAULT_DAILY_SCORE_SUMMARY,
  parseCustomLineupTitle, type DailyCompletedAtBat,
} from '@initial-baseball/shared';
import {
  DAILY_COMPLETED_RESULT_STORAGE_PREFIX, getDailyCompletedResultStorageKey,
  readStoredDailyCompletedResult,
} from './dailyCompletedResultClient';
import { isOfficialDailyOccurrenceId } from '@initial-baseball/daily/official-edition-identity';
import type { DailyGameState } from '@initial-baseball/shared';
import { isArchiveDailyPuzzleId } from './dailyModeStorage';
import { isOriginalPrimaryPuzzleId } from './originalPrimaryReplayIdentity';

type ReadOnlyStorage = Pick<Storage, 'length' | 'key' | 'getItem'>;
export type BrowserCompletedGame = {
  editionTitle?: string;
  /** Anonymous completed-result exclusion for comparison reads only; never render it. */
  comparisonResultId?: string;
  originalPrimaryReplay?: true;
  key: string;
  puzzleId: string;
  puzzleDate: string;
  puzzleNumber: number;
  mode: 'Daily' | 'Archive' | 'Classic';
  rulesetVersion: string;
  submissionStatus: 'pending' | 'submitted' | 'conflict' | 'rejected';
  score: number;
  maximum: number | null;
  totalAtBats: number;
  atBats: Array<DailyCompletedAtBat & { score: number }>;
};
export type BrowserCompletedGameHistory =
  | { status: 'unavailable' }
  | { status: 'ready'; games: BrowserCompletedGame[]; unreadableRecords: number };

// The existing submission:v1 format is the shipped nine-slot Daily/Classic
// contract, not a guessed length for future Daily or Custom formats.
const LEGACY_SUBMISSION_TOTAL_AT_BATS = 9;

export function readBrowserCompletedGameHistory(storage: ReadOnlyStorage | null): BrowserCompletedGameHistory {
  if (storage === null) return { status: 'unavailable' };
  const games: BrowserCompletedGame[] = [];
  let unreadableRecords = 0;
  try {
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
    for (const key of keys) {
      if (key?.startsWith(EDITION_HISTORY) || key?.startsWith(PRIMARY_HISTORY)) {
        const raw = storage.getItem(key);
        if (raw === null) continue;
        try {
          const game = key.startsWith(PRIMARY_HISTORY) ? readPrimary(key, JSON.parse(raw)) : readEdition(key, JSON.parse(raw));
          if (game) games.push(game);
          else unreadableRecords++;
        } catch { unreadableRecords++; }
        continue;
      }
      if (!key?.startsWith(DAILY_COMPLETED_RESULT_STORAGE_PREFIX + ':')) continue;
      const read = readStoredDailyCompletedResult(storage, key);
      if (read.kind === 'missing') continue;
      if (read.kind !== 'valid') { unreadableRecords++; continue; }
      const { submission, status } = read.record;
      let expectedKey: string;
      try { expectedKey = getDailyCompletedResultStorageKey(submission); }
      catch { unreadableRecords++; continue; }
      if (key !== expectedKey
        || !isCalendarDate(submission.puzzleDate) || submission.puzzleNumber < 1) {
        unreadableRecords++; continue;
      }
      const replay = replayCompletedAtBats(submission.completedAtBats, submission.rulesetVersion);
      if (replay === null) { unreadableRecords++; continue; }
      const classic = submission.rulesetVersion === CLASSIC_DAILY_RULESET_VERSION;
      const originalPrimaryReplay = submission.rulesetVersion === 'points-v4'
        && hasOriginalPrimaryReplayMarker(storage, submission.puzzleDate, submission.puzzleId);
      games.push({
        ...(originalPrimaryReplay ? { originalPrimaryReplay: true as const } : {}),
        ...(status === 'submitted' ? { comparisonResultId: submission.submissionId } : {}),
        key, puzzleId: submission.puzzleId, puzzleDate: submission.puzzleDate,
        puzzleNumber: submission.puzzleNumber, rulesetVersion: submission.rulesetVersion,
        mode: classic ? 'Classic' : isArchiveDailyPuzzleId(submission.puzzleId) ? 'Archive' : 'Daily',
        submissionStatus: status, score: classic ? replay.state.score.runs : replay.state.points.points,
        maximum: classic ? null : replay.state.points.maximumPoints,
        totalAtBats: replay.state.points.totalAtBats, atBats: replay.atBats,
      });
    }
  } catch { return { status: 'unavailable' }; }
  games.sort((a, b) => b.puzzleDate.localeCompare(a.puzzleDate) || a.key.localeCompare(b.key));
  return { status: 'ready', games, unreadableRecords };
}

function replayCompletedAtBats(
  facts: DailyCompletedAtBat[],
  rulesetVersion: Parameters<typeof createDailyPointsSummary>[0],
): { state: DailyRulesetEngineState; atBats: BrowserCompletedGame['atBats'] } | null {
  const totalAtBats = LEGACY_SUBMISSION_TOTAL_AT_BATS;
  if (facts.length > totalAtBats) return null;
  let state: DailyRulesetEngineState = {
    inning: { inningNumber: 1, outs: 0, maxOuts: 3, bases: { ...DEFAULT_DAILY_BASE_STATE },
      completedAtBats: [], currentAtBat: null },
    score: { ...DEFAULT_DAILY_SCORE_SUMMARY },
    points: createDailyPointsSummary(rulesetVersion, totalAtBats),
  };
  const atBats: BrowserCompletedGame['atBats'] = [];
  for (const [i, fact] of facts.entries()) {
    if (state.points.completed || !fact || typeof fact.initials !== 'string' || !fact.initials.trim()) return null;
    const normalized = normalizeDailyTerminalAtBat(fact, { pitchNumber: i + 1, initials: fact.initials });
    if (!normalized.ok) return null;
    const priorScore = rulesetVersion === CLASSIC_DAILY_RULESET_VERSION ? state.score.runs : state.points.points;
    state = applyDailyOutcomeForRuleset({ ...state, ...normalized.atBat, rulesetVersion, totalAtBats });
    const nextScore = rulesetVersion === CLASSIC_DAILY_RULESET_VERSION ? state.score.runs : state.points.points;
    atBats.push({ ...normalized.atBat, score: nextScore - priorScore });
  }
  return state.points.completed ? { state, atBats } : null;
}

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Local display-only navigation metadata; never grants replay or scoring authority.
const ORIGINAL_PRIMARY_LINK = 'initial-baseball:original-primary-link:v1:';
function originalPrimaryMarkerKey(date: string, id: string) { return ORIGINAL_PRIMARY_LINK + date + ':' + id; }
export function rememberOriginalPrimaryReplay(storage: Pick<Storage, 'setItem'>, date: string, id: string): void {
  if (isCalendarDate(date) && isOriginalPrimaryPuzzleId(date, id)) storage.setItem(originalPrimaryMarkerKey(date, id), '1');
}
function hasOriginalPrimaryReplayMarker(storage: Pick<Storage, 'getItem'>, date: string, id: string): boolean {
  if (!isCalendarDate(date) || !isOriginalPrimaryPuzzleId(date, id)) return false;
  try { return storage.getItem(originalPrimaryMarkerKey(date, id)) === '1'; }
  catch { return false; }
}

// Display only. Never feed these local records into submission, eligibility or progression.
const EDITION_HISTORY = 'initial-baseball:official-history:v1:';

function readEdition(key: string, value: unknown): BrowserCompletedGame | null {
  if (!value || typeof value !== 'object') return null;
  const { puzzleId, puzzleDate, puzzleNumber, rulesetVersion, title, facts } = value as Record<string, unknown>;
  const parsedTitle = parseCustomLineupTitle(title);
  if (typeof puzzleId !== 'string' || !puzzleId.startsWith('daily-ed-v1-') ||
      !isOfficialDailyOccurrenceId(puzzleId.slice('daily-ed-v1-'.length)) ||
      typeof puzzleDate !== 'string' || !isCalendarDate(puzzleDate) ||
      key !== EDITION_HISTORY + puzzleId + ':' + puzzleDate ||
      typeof puzzleNumber !== 'number' || !Number.isSafeInteger(puzzleNumber) || puzzleNumber < 1 ||
      rulesetVersion !== 'points-v4' || !parsedTitle.ok || parsedTitle.title !== title ||
      !Array.isArray(facts) || facts.length !== 9) return null;
  const replay = replayCompletedAtBats(facts, rulesetVersion);
  if (!replay) return null;
  return { key, puzzleId, puzzleDate, puzzleNumber, rulesetVersion, editionTitle: parsedTitle.title,
    mode: 'Daily', submissionStatus: 'submitted', score: replay.state.points.points,
    maximum: replay.state.points.maximumPoints, totalAtBats: 9, atBats: replay.atBats };
}

export function rememberCompletedEdition(storage: Pick<Storage, 'setItem'>, title: string,
  game: Pick<DailyGameState, 'rulesetVersion' | 'completedAtBats'> & {
    puzzle: Pick<DailyGameState['puzzle'], 'id' | 'puzzleDate' | 'puzzleNumber'>;
  }): void {
  const { id: puzzleId, puzzleDate, puzzleNumber } = game.puzzle;
  const key = EDITION_HISTORY + puzzleId + ':' + puzzleDate;
  const row = { puzzleId, puzzleDate, puzzleNumber, rulesetVersion: game.rulesetVersion, title,
    facts: game.completedAtBats.map(({ pitchNumber, initials, outcome, hintsRevealed, wrongGuesses, resolution }) =>
      ({ pitchNumber, initials, outcome, hintsRevealed, wrongGuesses, resolution })) };
  if (readEdition(key, row)) storage.setItem(key, JSON.stringify(row));
}

/** Server-owned original result history is display-only, separate from the
 * legacy upload outbox. It must never become a new submission. */
const PRIMARY_HISTORY = 'initial-baseball:original-primary-history:v1:';
function readPrimary(key: string, value: unknown): BrowserCompletedGame | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { puzzleId, puzzleDate, puzzleNumber, rulesetVersion, facts, comparisonResultId } = value as Record<string, unknown>;
  if (typeof puzzleId !== 'string' || typeof puzzleDate !== 'string' || !isCalendarDate(puzzleDate)
    || !isOriginalPrimaryPuzzleId(puzzleDate, puzzleId)
    || key !== PRIMARY_HISTORY + puzzleId + ':' + puzzleDate
    || typeof puzzleNumber !== 'number' || !Number.isSafeInteger(puzzleNumber) || puzzleNumber < 1
    || rulesetVersion !== 'points-v4' || !Array.isArray(facts) || facts.length !== 9
    || typeof comparisonResultId !== 'string'
    || !/^original-primary-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(comparisonResultId)) return null;
  const replay = replayCompletedAtBats(facts, rulesetVersion);
  if (!replay) return null;
  return { key,puzzleId,puzzleDate,puzzleNumber,rulesetVersion,mode:'Daily',originalPrimaryReplay:true,
    comparisonResultId, submissionStatus:'submitted',score:replay.state.points.points,
    maximum:replay.state.points.maximumPoints,totalAtBats:9,atBats:replay.atBats };
}
export function rememberCompletedOriginalPrimary(storage: Pick<Storage,'setItem'>, game: Pick<DailyGameState,'rulesetVersion'|'completedAtBats'> & {
  puzzle: Pick<DailyGameState['puzzle'],'id'|'puzzleDate'|'puzzleNumber'>;
}, comparisonResultId: string) {
  const { id:puzzleId,puzzleDate,puzzleNumber } = game.puzzle;
  const key=PRIMARY_HISTORY+puzzleId+':'+puzzleDate;
  const row={puzzleId,puzzleDate,puzzleNumber,rulesetVersion:game.rulesetVersion,comparisonResultId,
    facts:game.completedAtBats.map(({pitchNumber,initials,outcome,hintsRevealed,wrongGuesses,resolution})=>
      ({pitchNumber,initials,outcome,hintsRevealed,wrongGuesses,resolution}))};
  if (readPrimary(key,row)) storage.setItem(key,JSON.stringify(row));
}
