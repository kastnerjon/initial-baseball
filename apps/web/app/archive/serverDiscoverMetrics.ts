import 'server-only';
import { createDailyNineComparisonService, deriveDailyNineCompletedComparison } from '@initial-baseball/daily';
import { createSupabaseDailyNineComparisonRepository, readDiscoverCompletedSources } from '../supabaseDailyNineComparisonRepository';
import { createServerSupabaseClient } from '../serverSupabaseClient';
import type { UnifiedArchiveEntry, UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';
import { getOfficialDailyEditionPlayMode } from '../serverOfficialDailyEditionChoice';
import { isDailyNineComparisonReadApiEnabled } from '../dailyNineComparisonHttp';
import { isAuthoritativeOriginalPrimaryReadEnabled } from '../originalPrimaryReadAvailability';
import { readCurrentFrozenPrimaryIdentity } from '../serverAuthoritativeOriginalPrimary';
import type { ExactSavedProgressIdentity } from './browserArchiveSavedProgress';
import type { DiscoverMetrics, DiscoverMetricsPage } from './discoverTableModel';

const OPTIONAL_READ_LIMIT = 6;
const OPTIONAL_READ_MS = 2500;
// Shared across concurrent Discover renders in this server instance. No queued
// optional reads under saturation; gameplay reads do not acquire these slots.
let activeReads = 0;
export async function optionalRead<T>(signal: AbortSignal, read: () => Promise<T>): Promise<T | undefined> {
  if (signal.aborted || activeReads >= OPTIONAL_READ_LIMIT) return undefined;
  activeReads++;
  try { return await read(); }
  catch { return undefined; }
  finally { activeReads--; }
}

/** Only already-admitted exact-ID rows, using existing completed-result aggregates.
 * Never initiate primary issuance or send bucket distributions, result identifiers,
 * clues or other player records. All optional provider reads share one deadline. */
export async function readDiscoverMetrics(page: UnifiedArchivePage,
  statusOnly?: Extract<UnifiedArchiveEntry, { kind: 'current-primary' }>): Promise<DiscoverMetricsPage> {
  const entries = page.dates.flatMap(group => group.editions);
  let currentIdentity: ExactSavedProgressIdentity | undefined;
  const identities: ExactSavedProgressIdentity[] = [];
  const visibleCurrent = entries.find(e => e.kind === 'current-primary');
  const current = visibleCurrent ?? statusOnly;
  for (const entry of entries) {
    if (entry.kind === 'sealed-primary' || (entry.kind === 'official-secondary' && getOfficialDailyEditionPlayMode(entry) === 'ranked')) {
      identities.push({ puzzleId: entry.puzzleId, puzzleDate: entry.puzzleDate, puzzleNumber: entry.puzzleNumber });
    }
  }
  const byPuzzleId: Record<string, DiscoverMetrics> = Object.create(null);
  const output = () => ({ ...(currentIdentity ? { currentIdentity } : {}), byPuzzleId: { ...byPuzzleId } });
  const aggregateEnabled = isDailyNineComparisonReadApiEnabled();
  const readCurrent = current !== undefined && isAuthoritativeOriginalPrimaryReadEnabled();
  if (!readCurrent && (!aggregateEnabled || !identities.length)) return output();

  const controller = new AbortController();
  const { signal } = controller;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>(resolve => {
    timer = setTimeout(() => { controller.abort(); resolve(); }, OPTIONAL_READ_MS);
  });
  try {
    const db = createServerSupabaseClient();
    // Current identity can stall independently. Never wait for it to start the archive read.
    const archiveTask = async () => {
      if (!aggregateEnabled || !identities.length) return;
      const batch = await optionalRead(signal, async () => {
        const sources = await readDiscoverCompletedSources(db, identities, signal);
        return sources.map((source, i) => deriveDailyNineCompletedComparison(
          { ...identities[i]!, rulesetVersion: 'points-v4' }, source));
      });
      if (!signal.aborted && batch) {
        for (const result of batch) {
          byPuzzleId[result.puzzleId] = { plays: result.completedGameCount, average: result.averageTotalPoints };
        }
      }
    };
    const currentTask = async () => {
      if (!current || !readCurrent) return;
      const identity = await optionalRead(signal, () => readCurrentFrozenPrimaryIdentity(db, current.puzzleDate, signal));
      if (signal.aborted || !identity || identity.puzzleDate !== current.puzzleDate
        || identity.puzzleNumber !== current.puzzleNumber) return;
      const key = { puzzleId: identity.puzzleId, puzzleDate: identity.puzzleDate, puzzleNumber: identity.puzzleNumber };
      currentIdentity = key;
      if (!aggregateEnabled || !visibleCurrent) return;
      const service = createDailyNineComparisonService(createSupabaseDailyNineComparisonRepository(db, { signal }));
      const result = await optionalRead(signal, () => service.getCompletedGames({ ...key, rulesetVersion: 'points-v4' }));
      if (!signal.aborted && result) byPuzzleId[identity.puzzleId] = { plays: result.completedGameCount, average: result.averageTotalPoints };
    };
    await Promise.race([deadline, Promise.all([currentTask(), archiveTask()])]);
  } catch { /* unavailable aggregate service; navigation remains usable */ }
  finally { controller.abort(); if (timer !== undefined) clearTimeout(timer); }
  return output();
}
