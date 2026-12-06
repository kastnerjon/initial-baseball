import 'server-only';
import { validateIssuedDailyCalendarDate } from '@initial-baseball/daily';
import { POINTS_V4_DAILY_RULESET_VERSION, type DailyPuzzle } from '@initial-baseball/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { isOriginalPrimaryPuzzleId } from './originalPrimaryReplayIdentity';
import { isOriginalPrimaryArchiveReplayVisible } from './serverOfficialDailyArchiveSection';
import { readMarkedOriginalPrimary } from './serverAuthoritativeOriginalPrimary';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { createDailyRuntimeService } from './dailyRuntimeService';
import { createDailyProgressionTokenCodec } from './dailyProgressionToken';
import { getDailyProgressionSecret } from './dailyProgressionSecret';
import { getCanonicalRuntime, getCanonicalRevealReader } from './serverCanonicalData';
import type { DailyBootstrap } from './dailyRuntimeContracts';

/** Same points-v4, token codec, canonical reveals and bundle transport as Today's primary. */
function bootstrap(puzzle: DailyPuzzle): Promise<DailyBootstrap> {
  return createDailyRuntimeService({
    createPuzzle: () => puzzle,
    progressionTokens: createDailyProgressionTokenCodec(getDailyProgressionSecret()),
    resolveLegacyPlayerId: id => getCanonicalRuntime().requireCanonicalPlayerId(id),
    getCanonicalReveal: id => getCanonicalRevealReader().getReveal(id),
  }).getBootstrap(puzzle.puzzleDate, POINTS_V4_DAILY_RULESET_VERSION);
}

export async function loadOriginalPrimaryReplayBootstrap(date: string, puzzleId: string, options: {
  environment?: Record<string, string | undefined>;
  today?: () => string;
  createClient?: () => SupabaseClient;
  read?: typeof readMarkedOriginalPrimary;
  bootstrap?: typeof bootstrap;
} = {}): Promise<DailyBootstrap | null> {
  if (!isOriginalPrimaryArchiveReplayVisible(options.environment)) return null;
  const today = options.today ?? getPacificDailyDateString;
  try { validateIssuedDailyCalendarDate(date); } catch { return null; }
  if (date >= today() || !isOriginalPrimaryPuzzleId(date, puzzleId)) return null;
  const puzzle = await (options.read ?? readMarkedOriginalPrimary)(
    (options.createClient ?? createServerSupabaseClient)(), date, puzzleId, today);
  if (puzzle === null || puzzle.id !== puzzleId || puzzle.puzzleDate !== date || date >= today()) return null;
  const result = await (options.bootstrap ?? bootstrap)(puzzle);
  if (result.puzzle.id !== puzzleId || result.puzzle.puzzleDate !== date
    || result.rulesetVersion !== POINTS_V4_DAILY_RULESET_VERSION) throw new Error('Original Daily replay unavailable.');
  return result;
}
