import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { featuredLineupPath, isFeaturedLineupTickerEnabled, readFeaturedReferences,
  type FeaturedLineupReference, type FeaturedLineupTile } from './featuredLineup';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { getOfficialDailyEditionPlayMode, isOfficialDailyEditionPracticeVisible } from './serverOfficialDailyEditionChoice';
import { isOriginalPrimaryArchiveReplayVisible } from './serverOfficialDailyArchiveSection';
import { readReleasedOfficialDailyEdition } from './serverOfficialDailyEditionCatalog';
import { readMarkedOriginalPrimary } from './serverAuthoritativeOriginalPrimary';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { requiredPrimaryStart, requiredPreparedPrimaryStart } from './forwardPrimaryPolicy';

const DEADLINE_MS = 1200;
const MAX_ACTIVE_READS = 6;
const PER_REQUEST_READS = 3;
let activeReads = 0;

async function optionalRead<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T | undefined> {
  if (signal.aborted || activeReads >= MAX_ACTIVE_READS) return undefined;
  activeReads++;
  try { return await work(); }
  catch { return undefined; }
  finally { activeReads--; }
}

async function readSelection(client: SupabaseClient, signal: AbortSignal): Promise<FeaturedLineupReference[]> {
  const { data, error } = await client.from('featured_lineup_selection').select('targets')
    .eq('singleton', true).limit(1).abortSignal(signal);
  if (error || !Array.isArray(data) || data.length > 1) throw new Error('Featured selection unavailable.');
  return data.length === 0 ? [] : readFeaturedReferences(data[0]?.targets);
}

type Options = {
  environment?: Record<string, string | undefined>;
  now?: () => Date;
  createClient?: () => SupabaseClient;
  signal?: AbortSignal;
  readSelection?: typeof readSelection;
  readNamed?: typeof readReleasedOfficialDailyEdition;
  readOriginal?: typeof readMarkedOriginalPrimary;
};

async function resolveTarget(client: SupabaseClient, ref: FeaturedLineupReference,
  captured: Date, today: string, signal: AbortSignal, options: Options): Promise<FeaturedLineupTile | null> {
  if (ref.puzzleDate > today || signal.aborted) return null;
  const href = featuredLineupPath(ref);
  if (ref.kind === 'named') {
    if (!isOfficialDailyEditionPracticeVisible(options.environment)) return null;
    const edition = await (options.readNamed ?? readReleasedOfficialDailyEdition)(client, ref.puzzleId, ref.puzzleDate, captured, signal);
    if (!edition || edition.editionNumber < 2 || edition.puzzleId !== ref.puzzleId || edition.puzzleDate !== ref.puzzleDate) return null;
    const mode = getOfficialDailyEditionPlayMode(edition, options.environment);
    return mode === 'unavailable' ? null : { ...ref, href, title: edition.title, practice: mode === 'practice' };
  }
  if (ref.puzzleDate >= today || !isOriginalPrimaryArchiveReplayVisible(options.environment)) return null;
  const puzzle = await (options.readOriginal ?? readMarkedOriginalPrimary)(client, ref.puzzleDate, ref.puzzleId,
    () => getPacificDailyDateString((options.now ?? (() => new Date()))()), requiredPrimaryStart(options.environment), requiredPreparedPrimaryStart(options.environment), signal);
  return puzzle?.id === ref.puzzleId && puzzle.puzzleDate === ref.puzzleDate
    ? { ...ref, href, title: 'Daily Nine · ' + ref.puzzleDate, practice: false } : null;
}

/** Fixed, optional metadata read. Never publish, bootstrap, or read player results. */
export async function readFeaturedLineups(options: Options = {}): Promise<FeaturedLineupTile[]> {
  if (!isFeaturedLineupTickerEnabled(options.environment) || options.signal?.aborted) return [];
  const clock = options.now ?? (() => new Date());
  const captured = clock();
  const today = getPacificDailyDateString(captured);
  const controller = new AbortController();
  const signal = controller.signal;
  const tiles: Array<FeaturedLineupTile | null | undefined> = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finish: () => void = () => {};
  const deadline = new Promise<void>(resolve => { finish = resolve; });
  const cancel = () => { controller.abort(); finish(); };
  options.signal?.addEventListener('abort', cancel, { once: true });
  timer = setTimeout(cancel, DEADLINE_MS);
  try {
    const work = async () => {
      const client = (options.createClient ?? createServerSupabaseClient)();
      const refs = await optionalRead(signal, () => (options.readSelection ?? readSelection)(client, signal));
      if (!refs || signal.aborted) return;
      let index = 0;
      await Promise.all(Array.from({ length: Math.min(PER_REQUEST_READS, refs.length) }, async () => {
        while (!signal.aborted && index < refs.length) {
          const slot = index++;
          const tile = await optionalRead(signal, () => resolveTarget(client, refs[slot]!, captured, today, signal, options));
          if (!signal.aborted) tiles[slot] = tile;
        }
      }));
    };
    await Promise.race([work().catch(() => {}), deadline]);
    if (options.signal?.aborted || getPacificDailyDateString(clock()) !== today) return [];
    return tiles.filter((tile): tile is FeaturedLineupTile => tile != null);
  } finally {
    controller.abort();
    if (timer !== undefined) clearTimeout(timer);
    options.signal?.removeEventListener('abort', cancel);
  }
}
