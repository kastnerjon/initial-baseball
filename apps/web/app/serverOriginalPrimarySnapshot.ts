import 'server-only';
import { isDeepStrictEqual } from 'node:util';
import {
  clonePermanentDailyIssuedClueSnapshot, createEditorialDailyPuzzleId,
  createPermanentDailyIssuedClueSnapshot, getDailyPuzzleNumber, validateIssuedDailyCalendarDate,
  type PermanentDailyIssuedClueSnapshot,
} from '@initial-baseball/daily';
import {
  DEFAULT_DAILY_HINT_CONFIG, DEFAULT_DAILY_STATS_HINT_CONFIG, POINTS_V4_DAILY_RULESET_VERSION,
  type DailyPuzzle,
} from '@initial-baseball/shared';
import {
  materializeOfficialDailyIssuedPuzzle, type PermanentDailyPlayerResolver,
} from './permanentDailyPuzzleMaterialization';

type Cohort = Readonly<{
  puzzleId: string; puzzleDate: string; puzzleNumber: number; rulesetVersion: string;
}>;
export type OriginalPrimarySnapshot = Cohort & Readonly<{ clueSnapshot: PermanentDailyIssuedClueSnapshot }>;

const invalid = () => new Error('Original Daily snapshot could not be verified.');
const layout = DEFAULT_DAILY_HINT_CONFIG.map(({ slot, hintType, displayLabel }) =>
  ({ slot, hintType, displayLabel }));

function verified(row: OriginalPrimarySnapshot, expected: Cohort) {
  const { puzzleId, puzzleDate, puzzleNumber, rulesetVersion } = row;
  validateIssuedDailyCalendarDate(puzzleDate);
  const clueSnapshot = clonePermanentDailyIssuedClueSnapshot(row.clueSnapshot);
  const ids = clueSnapshot.pitches.map(p => p.canonicalPlayerId);
  if (rulesetVersion !== POINTS_V4_DAILY_RULESET_VERSION ||
      puzzleNumber !== getDailyPuzzleNumber(puzzleDate) || new Set(ids).size !== 9 ||
      puzzleId !== createEditorialDailyPuzzleId(puzzleDate, ids) ||
      !isDeepStrictEqual(layout, clueSnapshot.hintLayout) ||
      !isDeepStrictEqual(row.clueSnapshot, clueSnapshot) ||
      !isDeepStrictEqual({ puzzleId, puzzleDate, puzzleNumber, rulesetVersion }, expected)) throw invalid();
  return { puzzleId, puzzleDate, puzzleNumber, rulesetVersion, clueSnapshot };
}

/** Validate private persisted content without regenerating clues or granting serving authority. */
export function verifyOriginalPrimarySnapshot(row: OriginalPrimarySnapshot, expected: Cohort): OriginalPrimarySnapshot {
  try { return verified(row, expected); } catch { throw invalid(); }
}

/** Capture the actual server puzzle before play. Never rebuild historical clues here. */
export function captureOriginalPrimary(puzzle: DailyPuzzle, rulesetVersion: string): OriginalPrimarySnapshot {
  try {
    if (!isDeepStrictEqual(puzzle.hintConfig, DEFAULT_DAILY_HINT_CONFIG) ||
        !isDeepStrictEqual(puzzle.statsHintConfig, DEFAULT_DAILY_STATS_HINT_CONFIG)) throw invalid();
    const cohort = { puzzleId: puzzle.id, puzzleDate: puzzle.puzzleDate,
      puzzleNumber: puzzle.puzzleNumber, rulesetVersion };
    const clueSnapshot = createPermanentDailyIssuedClueSnapshot({
      hintLayout: layout,
      pitches: puzzle.pitches.map(({ pitchNumber, player, hints }) => ({
        pitchNumber, canonicalPlayerId: player.playerId, initials: player.initials,
        hintValues: layout.map(({ hintType }) => hints[hintType] ?? ''),
      })),
    });
    return verified({ ...cohort, clueSnapshot }, cohort);
  } catch { throw invalid(); }
}

/** Private evidence comparison only. Equality cannot establish deployment provenance. */
export function matchesOriginalPrimaryEvidence(candidate: OriginalPrimarySnapshot,
  observed: Cohort, reconstructed: DailyPuzzle): boolean {
  try {
    return isDeepStrictEqual(verified(candidate, observed),
      captureOriginalPrimary(reconstructed, observed.rulesetVersion));
  } catch { return false; }
}

/** Caller must independently authorize provenance and release date before serving. */
export function restoreOriginalPrimary(row: OriginalPrimarySnapshot, expected: Cohort,
  resolvePlayer?: PermanentDailyPlayerResolver): DailyPuzzle {
  try { return materializeOfficialDailyIssuedPuzzle(verified(row, expected), resolvePlayer); }
  catch { throw invalid(); }
}
