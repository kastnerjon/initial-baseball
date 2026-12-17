import 'server-only';
import { createDailyNineComparisonService } from '@initial-baseball/daily';
import { createSupabaseDailyNineComparisonRepository } from '../supabaseDailyNineComparisonRepository';
import { createServerSupabaseClient } from '../serverSupabaseClient';
import type { UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';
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
async function optionalRead<T>(signal: AbortSignal, read: () => Promise<T>): Promise<T | undefined> {
  if (signal.aborted || activeReads >= OPTIONAL_READ_LIMIT) return undefined;
  activeReads++;
  try { return await read(); }
  catch { return undefined; }
  finally { activeReads--; }
}

/** Only already-admitted exact-ID rows, using existing completed-result aggregates.
 * Never initiate primary issuance or send bucket distributions, result identifiers,
 * clues or other player records. All optional provider reads share one deadline. */
export async function readDiscoverMetrics(page: UnifiedArchivePage): Promise<DiscoverMetricsPage> {
  const entries = page.dates.flatMap(group => group.editions);
  let currentIdentity: ExactSavedProgressIdentity | undefined;
  const identities: ExactSavedProgressIdentity[] = [];
  const current = entries.find(e => e.kind === 'current-primary');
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
    const service = aggregateEnabled
      ? createDailyNineComparisonService(createSupabaseDailyNineComparisonRepository(db, { signal })) : null;
    async function aggregate(id: ExactSavedProgressIdentity) {
      if (!service) return;
      const result = await optionalRead(signal, () => service.getCompletedGames({ ...id, rulesetVersion: 'points-v4' }));
      if (!signal.aborted && result) byPuzzleId[id.puzzleId] = { plays: result.completedGameCount, average: result.averageTotalPoints };
    }
    const currentTask = async () => {
      if (!current || !readCurrent) return;
      const identity = await optionalRead(signal, () => readCurrentFrozenPrimaryIdentity(db, current.puzzleDate, signal));
      if (signal.aborted || !identity || identity.puzzleDate !== current.puzzleDate
        || identity.puzzleNumber !== current.puzzleNumber) return;
      currentIdentity = identity;
      await aggregate(identity);
    };
    let next = 0;
    const workers = service ? Array.from({ length: Math.min(readCurrent ? OPTIONAL_READ_LIMIT - 1 : OPTIONAL_READ_LIMIT, identities.length) }, async () => {
      while (!signal.aborted && next < identities.length) await aggregate(identities[next++]!);
    }) : [];
    await Promise.race([deadline, Promise.all([currentTask(), ...workers])]);
  } catch { /* unavailable aggregate service; navigation remains usable */ }
  finally { controller.abort(); if (timer !== undefined) clearTimeout(timer); }
  return output();
}
