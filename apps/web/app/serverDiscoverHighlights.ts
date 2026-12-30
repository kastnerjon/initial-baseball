import 'server-only';
import { isIssuanceBoundCompetitionEnabled } from './officialDailyCompetitionMode';
import { OFFICIAL_DISCOVER_START } from './officialDiscoverQuery';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { publicHighlight } from './serverCommunity';
import { parseOfficialCatalogRow } from './serverOfficialDailyEditionCatalog';
import { getOfficialDailyEditionPlayMode, isOfficialDailyEditionChooserVisible,
  isOfficialDailyEditionCompetitiveVisible } from './serverOfficialDailyEditionChoice';
import { createServerSupabaseClient } from './serverSupabaseClient';

export type Highlight = { puzzleId: string; title: string; plays: number | null } & (
  { creator: string; creatorKey: string; publishedAt: string } |
  { puzzleDate: string; puzzleNumber: number }
);
export type Highlights = { kind: 'hot' | 'recent'; items: Highlight[] };

function unavailable(): never { throw new Error('Highlights unavailable'); }

// Keep status, scores and server publication records out of the transport.
export async function readDiscoverHighlights(now = new Date()): Promise<Highlights> {
  const today = getPacificDailyDateString(now);
  const bound = isIssuanceBoundCompetitionEnabled();
  const last = isOfficialDailyEditionChooserVisible() ? today
    : new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  const ids = !isOfficialDailyEditionCompetitiveVisible() ? [] : bound ? null
    : process.env.OFFICIAL_DAILY_COMPETITIVE_PRODUCTION_PUZZLE_IDS?.split(',').map(id => id.trim()) ?? [];
  const { data, error } = await createServerSupabaseClient().rpc('discover_highlights_v1', {
    p_first_day: OFFICIAL_DISCOVER_START, p_last_day: last, p_ranked_ids: ids,
  }).abortSignal(AbortSignal.timeout(2500));
  if (error || !data || (data.kind !== 'hot' && data.kind !== 'recent')
      || !Array.isArray(data.items) || data.items.length > 3 || (data.kind === 'hot' && data.items.length < 2)) unavailable();

  const items: Highlight[] = data.items.map((row: Record<string, unknown>) => {
    const plays = data.kind === 'hot' ? row.plays : null;
    if (data.kind === 'hot' && (typeof plays !== 'number' || !Number.isSafeInteger(plays) || plays < 1)) unavailable();
    const count = typeof plays === 'number' ? plays : null;
    if ('puzzleId' in row) {
      const item = publicHighlight(row);
      if (Date.parse(item.publishedAt) > now.getTime() + 5000) unavailable();
      return { ...item, plays: count };
    }
    const day = row.puzzle_date;
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)
        || day < OFFICIAL_DISCOVER_START || day > last) unavailable();
    const entry = parseOfficialCatalogRow(row, day, 'discovery', bound);
    if (getOfficialDailyEditionPlayMode(entry) !== 'ranked') unavailable();
    const { puzzleId, puzzleDate, puzzleNumber, title } = entry;
    return { puzzleId, puzzleDate, puzzleNumber, title, plays: count };
  });
  if (new Set(items.map(item => item.puzzleId)).size !== items.length) unavailable();
  return { kind: data.kind, items };
}
