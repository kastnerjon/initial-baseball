import 'server-only';
import { getDailyPuzzleNumber, validateIssuedDailyCalendarDate } from '@initial-baseball/daily';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { getOfficialDailyEditionPlayMode, isOfficialDailyEditionChooserVisible, readCurrentOfficialDailyEditionChoice } from './serverOfficialDailyEditionChoice';
import { isOfficialDailyArchiveVisible } from './serverOfficialDailyArchiveSection';
import { readPrivateOfficialDiscover } from './serverUnifiedOfficialDailyArchiveSection';
import { discoverPath, MAIN_LINEUP_TITLE, OFFICIAL_DISCOVER_START } from './officialDiscoverQuery';
import { datedMainPath } from './officialMainNavigation';
import { originalPrimaryReplayPath } from './originalPrimaryReplayIdentity';
import type { createServerSupabaseClient } from './serverSupabaseClient';

export type OfficialDateLineupChoice = Readonly<{
  kind: 'main' | 'named'; puzzleId: string | null; puzzleNumber: number;
  title: string; href: string;
}>;
export type OfficialDateLineupSelector = Readonly<{
  puzzleDate: string; choices: readonly OfficialDateLineupChoice[]; moreHref: string | null;
}>;
type Options = {
  environment?: Record<string, string | undefined>;
  now?: Date;
  createClient?: typeof createServerSupabaseClient;
};
function named(edition: { puzzleId: string; puzzleDate: string; puzzleNumber: number; title: string }): OfficialDateLineupChoice {
  return { kind: 'named', puzzleId: edition.puzzleId, puzzleNumber: edition.puzzleNumber,
    title: edition.title, href: '/daily/editions/' + encodeURIComponent(edition.puzzleId)
      + '?date=' + encodeURIComponent(edition.puzzleDate) };
}

const SELECTOR_TIMEOUT_MS = 1200;
/** Optional navigation metadata, never game admission or score authority. */
export async function readOfficialDateLineupSelector(date: string, options: Options = {}): Promise<OfficialDateLineupSelector | null> {
  if (!isOfficialDailyEditionChooserVisible(options.environment)) return null;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>(resolve => {
    timer = setTimeout(() => { controller.abort(); resolve(null); }, SELECTOR_TIMEOUT_MS);
  });
  try {
    return await Promise.race([readSelector(date, { ...options, signal: controller.signal }), deadline]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
async function readSelector(date: string, options: Options & { signal: AbortSignal }): Promise<OfficialDateLineupSelector | null> {
  try {
    validateIssuedDailyCalendarDate(date);
    const now = options.now ?? new Date();
    if (!Number.isFinite(now.getTime())) return null;
    const today = getPacificDailyDateString(now);
    if (date > today) return null;
    const archive = isOfficialDailyArchiveVisible(options.environment);
    if (date === today) {
      const page = await readCurrentOfficialDailyEditionChoice({}, { ...options, now });
      if (!page || page.puzzleDate !== date || page.editions.some(e => e.puzzleDate !== date)) return null;
      const choices: OfficialDateLineupChoice[] = [{ kind: 'main', puzzleId: null,
        puzzleNumber: getDailyPuzzleNumber(date), title: MAIN_LINEUP_TITLE, href: datedMainPath(date) },
        ...page.editions.filter(edition => getOfficialDailyEditionPlayMode(edition, options.environment) !== 'unavailable').map(named)];
      const moreHref = page.nextCursor === null ? null : archive && date >= OFFICIAL_DISCOVER_START
        ? discoverPath({ order: 'newest', date }, { puzzleDate: date, editionNumber: page.nextCursor })
        : '/daily/editions?afterEdition=' + page.nextCursor + '&cursorDate=' + encodeURIComponent(date);
      return { puzzleDate: date, choices, moreHref };
    }
    // Earlier unverified originals and beta copies are never linked as today's main.
    if (!archive || date < OFFICIAL_DISCOVER_START) return null;
    const page = await readPrivateOfficialDiscover({ date }, { ...options, now });
    if (!page || (page.nextCursor !== null && page.nextCursor.puzzleDate !== date)
      || page.dates.some(group => group.puzzleDate !== date
      || group.editions.some(entry => entry.puzzleDate !== date))) return null;
    const choices: OfficialDateLineupChoice[] = [];
    for (const group of page.dates) {
      for (const entry of group.editions) {
        if (entry.kind === 'sealed-primary') choices.push({ kind: 'main', puzzleId: entry.puzzleId,
          puzzleNumber: entry.puzzleNumber, title: MAIN_LINEUP_TITLE,
          href: originalPrimaryReplayPath(date, entry.puzzleId) });
        else if (entry.kind === 'official-secondary'
          && getOfficialDailyEditionPlayMode(entry, options.environment) !== 'unavailable') choices.push(named(entry));
      }
    }
    return { puzzleDate: date, choices,
      moreHref: page.nextCursor === null ? null : discoverPath({ order: 'newest', date }, page.nextCursor) };
  } catch {
    // Navigation failure must not prevent opening the already admitted game.
    return null;
  }
}
