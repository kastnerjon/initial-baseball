import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { featuredLineupPath, isFeaturedLineupTickerEnabled, readFeaturedReferences,
  type FeaturedLineupReference, type FeaturedLineupTile } from './featuredLineup';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { isIssuanceBoundCompetitionEnabled } from './officialDailyCompetitionMode';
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

type ReadFailure = 'capacitySkips' | 'providerFailures';
type Observation = {
  selection: 'not-read' | 'uninitialized' | 'configured' | 'unavailable';
  configured: number; rejected: number; omitted: number; resolved: number;
  capacitySkips: number; providerFailures: number; timedOut: boolean;
  crossedMidnight: boolean; durationMs: number;
};

async function optionalRead<T>(signal: AbortSignal, work: () => Promise<T>,
  onFailure: (reason: ReadFailure) => void): Promise<T | undefined> {
  if (signal.aborted) return undefined;
  if (activeReads >= MAX_ACTIVE_READS) { onFailure('capacitySkips'); return undefined; }
  activeReads++;
  try { return await work(); }
  catch { if (!signal.aborted) onFailure('providerFailures'); return undefined; }
  finally { activeReads--; }
}

type Selection = { refs: FeaturedLineupReference[]; rejected: number };

async function readSelection(client: SupabaseClient, signal: AbortSignal): Promise<Selection | null> {
  const { data, error } = await client.from('featured_lineup_selection').select('targets')
    .eq('singleton', true).limit(1).abortSignal(signal);
  if (error || !Array.isArray(data) || data.length > 1) throw new Error('Featured selection unavailable.');
  if (data.length === 0) return null;
  const raw: unknown = data[0]?.targets;
  if (!Array.isArray(raw)) throw new Error('Featured selection unavailable.');
  const refs = readFeaturedReferences(raw);
  return { refs, rejected: raw.length - refs.length };
}

type Options = {
  environment?: Record<string, string | undefined>;
  now?: () => Date;
  createClient?: () => SupabaseClient;
  signal?: AbortSignal;
  readSelection?: typeof readSelection;
  readNamed?: typeof readReleasedOfficialDailyEdition;
  readOriginal?: typeof readMarkedOriginalPrimary;
  observe?: (event: Observation) => void;
};

async function resolveTarget(client: SupabaseClient, ref: FeaturedLineupReference,
  captured: Date, today: string, signal: AbortSignal, options: Options): Promise<FeaturedLineupTile | null> {
  if (ref.puzzleDate > today || signal.aborted) return null;
  const href = featuredLineupPath(ref);
  if (ref.kind === 'named') {
    // A ranked publication must never silently become practice through a legacy reader.
    if (!isIssuanceBoundCompetitionEnabled(options.environment)
      || !isOfficialDailyEditionPracticeVisible(options.environment)) return null;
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
  const start = performance.now();
  const event: Observation = { selection: 'not-read', configured: 0, rejected: 0, omitted: 0,
    resolved: 0, capacitySkips: 0, providerFailures: 0, timedOut: false, crossedMidnight: false, durationMs: 0 };
  const failed = (reason: ReadFailure) => { event[reason]++; };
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
  if (options.signal?.aborted) cancel();
  timer = setTimeout(() => { event.timedOut = true; cancel(); }, DEADLINE_MS);
  try {
    const work = async () => {
      if (signal.aborted) return;
      const client = (options.createClient ?? createServerSupabaseClient)();
      const selection = await optionalRead(signal, () => (options.readSelection ?? readSelection)(client, signal), failed);
      if (signal.aborted) return;
      if (selection === undefined) { event.selection = 'unavailable'; return; }
      if (selection === null) { event.selection = 'uninitialized'; return; }
      event.selection = 'configured';
      const { refs, rejected } = selection;
      event.configured = refs.length + rejected;
      event.rejected = rejected;
      let index = 0;
      await Promise.all(Array.from({ length: Math.min(PER_REQUEST_READS, refs.length) }, async () => {
        while (!signal.aborted && index < refs.length) {
          const slot = index++;
          const tile = await optionalRead(signal, () => resolveTarget(client, refs[slot]!, captured, today, signal, options), failed);
          if (!signal.aborted) {
            tiles[slot] = tile;
            if (tile === null) event.omitted++;
          }
        }
      }));
    };
    await Promise.race([work().catch(() => { event.selection = 'unavailable'; failed('providerFailures'); }), deadline]);
    event.crossedMidnight = getPacificDailyDateString(clock()) !== today;
    if (options.signal?.aborted || event.crossedMidnight) return [];
    const result = tiles.filter((tile): tile is FeaturedLineupTile => tile != null);
    event.resolved = result.length;
    return result;
  } finally {
    controller.abort();
    if (timer !== undefined) clearTimeout(timer);
    options.signal?.removeEventListener('abort', cancel);
    event.durationMs = Math.round(performance.now() - start);
    // Fixed categories/counts only; never log a target, raw provider error, cookie or clues.
    if (options.observe) options.observe({ ...event });
    else if (event.selection === 'uninitialized' || event.selection === 'unavailable'
      || event.rejected || event.omitted || event.capacitySkips || event.providerFailures
      || event.timedOut || event.crossedMidnight) console.warn('Featured lineup optional read', event);
  }
}
