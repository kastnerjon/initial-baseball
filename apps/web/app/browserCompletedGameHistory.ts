import {
  applyDailyOutcomeForRuleset, createDailyPointsSummary, normalizeDailyTerminalAtBat, getDailyAtBatPoints,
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
import { readSignedGuestCompletion, SIGNED_COMPLETION_STORAGE_PREFIX } from './signedGameCompletionOutbox';
import { isOriginalPrimaryPuzzleId } from './originalPrimaryReplayIdentity';

type ReadOnlyStorage = Pick<Storage, 'length' | 'key' | 'getItem'>;
export type BrowserCompletedGame = {
  editionTitle?: string;
  customTitle?: string;
  signedPrimary?: true;
  populationAdmitted?: boolean;
  /** Anonymous completed-result exclusion for comparison reads only; never render it. */
  comparisonResultId?: string;
  originalPrimaryReplay?: true;
  key: string;
  puzzleId: string;
  puzzleDate: string;
  puzzleNumber: number | null;
  mode: 'Daily' | 'Archive' | 'Classic' | 'Custom';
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

type OfficialSelection = { identities: readonly { puzzleId: string; puzzleDate: string }[]; signedGuest: boolean };

// Use direct keys for the admitted day. Signed guest outboxes alone are keyed
// by attempt, so inspect that namespace only when a guest primary needs it.
function historyKeys(storage: ReadOnlyStorage, selection?: OfficialSelection) {
  if (!selection) return Array.from({ length: storage.length }, (_, i) => storage.key(i));
  const keys = selection.identities.map(({ puzzleId, puzzleDate }) => puzzleId.startsWith('daily-ed-v1-')
    ? EDITION_HISTORY + puzzleId + ':' + puzzleDate
    : getDailyCompletedResultStorageKey({ puzzleId, puzzleDate, rulesetVersion: 'points-v4' }));
  if (selection.signedGuest) {
    for (let i = 0, length = storage.length; i < length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(SIGNED_COMPLETION_STORAGE_PREFIX)) keys.push(key);
    }
  }
  return keys;
}

export function readBrowserCompletedGameHistory(storage: ReadOnlyStorage | null, selection?: OfficialSelection): BrowserCompletedGameHistory {
  if (storage === null) return { status: 'unavailable' };
  const games: BrowserCompletedGame[] = [];
  let unreadableRecords = 0;
  try {
    const keys = historyKeys(storage, selection);
    for (const key of keys) {
      if (key?.startsWith(CUSTOM_GUEST_HISTORY)) {
        try {
          const raw = storage.getItem(key);
          if (raw === null) continue;
          const game = readGuestCustom(key, JSON.parse(raw));
          if (game) games.push(game);
          else unreadableRecords++;
        } catch { unreadableRecords++; }
        continue;
      }
      if (key?.startsWith(SIGNED_COMPLETION_STORAGE_PREFIX)) {
        try {
          const row = readSignedGuestCompletion(key, storage.getItem(key));
          if (!row) continue;
          if (selection && !selection.identities.some(id => id.puzzleId === row.identity.puzzleId
            && id.puzzleDate === row.identity.puzzleDate)) continue;
          if (!isCalendarDate(row.identity.puzzleDate)) { unreadableRecords++; continue; }
          const replay = replayCompletedAtBats(row.facts as DailyCompletedAtBat[], 'points-v4');
          if (!replay) { unreadableRecords++; continue; }
          games.push({ ...row.identity, key, mode: 'Daily', rulesetVersion: 'points-v4',
            signedPrimary: true, originalPrimaryReplay: true,
            submissionStatus: row.receipt ? 'submitted' : 'pending',
            ...(row.receipt ? { populationAdmitted: row.receipt.eligible } : {}),
            ...(row.receipt?.eligible ? { comparisonResultId: row.receipt.submissionId } : {}),
            score: replay.state.points.points, maximum: replay.state.points.maximumPoints,
            totalAtBats: 9, atBats: replay.atBats });
        } catch { unreadableRecords++; }
        continue;
      }
      if (key?.startsWith(EDITION_HISTORY)) {
        const raw = storage.getItem(key);
        if (raw === null) continue;
        try {
          const game = readEdition(key, JSON.parse(raw));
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

const CUSTOM_GUEST_HISTORY = 'initial-baseball:custom-guest-history:v1:';
const CUSTOM_ID = /^custom-lineup-v2-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

function readGuestCustom(key: string, value: unknown): BrowserCompletedGame | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { puzzleId, title, completedAt, strikeLimit, facts } = value as Record<string, unknown>;
  const parsed = parseCustomLineupTitle(title);
  if (typeof puzzleId !== 'string' || !CUSTOM_ID.test(puzzleId) || key !== CUSTOM_GUEST_HISTORY + puzzleId
    || !parsed.ok || parsed.title !== title || typeof completedAt !== 'string'
    || !Number.isFinite(Date.parse(completedAt)) || (strikeLimit !== 1 && strikeLimit !== 2 && strikeLimit !== 3)
    || !Array.isArray(facts) || facts.length < 1 || facts.length > 10) return null;
  const atBats: BrowserCompletedGame['atBats'] = [];
  for (const [i, fact] of facts.entries()) {
    if (!fact || typeof fact.initials !== 'string' || !fact.initials.trim()) return null;
    const result = normalizeDailyTerminalAtBat(fact, { pitchNumber: i + 1, initials: fact.initials }, strikeLimit);
    if (!result.ok) return null;
    const normalized = result.atBat;
    atBats.push({ ...normalized, score: getDailyAtBatPoints({ ...normalized, rulesetVersion: 'points-v4' }) });
  }
  // Custom has no calendar puzzle number/date. The date shown is completion date,
  // only for local ordering/display; no Daily comparison or admission uses it.
  return { key, puzzleId, customTitle: parsed.title, puzzleDate: new Date(completedAt).toISOString().slice(0, 10),
    puzzleNumber: null, mode: 'Custom', rulesetVersion: 'points-v4', submissionStatus: 'submitted',
    score: atBats.reduce((sum, row) => sum + row.score, 0), maximum: 4 * atBats.length,
    totalAtBats: atBats.length, atBats };
}

/** Only called after a guest's real Custom terminal admission succeeds. Local
 * history is display-only, never an account claim or a score submission. */
export function rememberCompletedGuestCustom(storage: Pick<Storage,'getItem'|'setItem'>, input: {
  puzzleId: string; title: string; completedAt: string; strikeLimit: 1 | 2 | 3;
  facts: readonly DailyCompletedAtBat[];
}): void {
  const key = CUSTOM_GUEST_HISTORY + input.puzzleId;
  const row = { ...input, facts: input.facts.map(({ pitchNumber, initials, outcome, hintsRevealed, wrongGuesses, resolution }) =>
    ({ pitchNumber, initials, outcome, hintsRevealed, wrongGuesses, resolution })) };
  if (storage.getItem(key) === null && readGuestCustom(key, row)) storage.setItem(key, JSON.stringify(row));
}
