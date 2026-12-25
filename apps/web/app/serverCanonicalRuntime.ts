import 'server-only';
import { requiredPrimaryStart, requiredPreparedPrimaryStart } from './forwardPrimaryPolicy';
import { createPrimaryDailySignedRuntime } from './primaryDailySignedRuntime';
import type { DailyRuntimePuzzle } from './dailyRuntimeContracts';
import { DAILY_PUZZLE_OVERRIDES } from './dailyPuzzleOverrides';
import { createDailyProgressionTokenCodec } from './dailyProgressionToken';
import { getDailyProgressionSecret } from './dailyProgressionSecret';
import { isAuthoritativeOriginalPrimaryReadEnabled } from './originalPrimaryReadAvailability';
import { createCachedPublicDailyPuzzleSource } from './publicDailyPuzzleCache';
import { createDailyRuntimeService } from './dailyRuntimeService';
import {
  createServerArchiveBetaRuntime,
  selectDailyProgressionRuntime,
} from './serverArchiveBetaRuntime';
import {
  getCanonicalRevealReader,
  getCanonicalRuntime,
  resolveCanonicalPlayerId,
} from './serverCanonicalData';

type MaterializedPublicDailyPuzzleSource = (date: string, publication?: () => Promise<unknown>) => Promise<DailyRuntimePuzzle>;

let materializedPublicDailyPuzzleSourcePromise: Promise<MaterializedPublicDailyPuzzleSource> | null = null;

const requiredFrom = requiredPrimaryStart();
const preparedFrom = requiredPreparedPrimaryStart();
const authoritativePrimaryRead = isAuthoritativeOriginalPrimaryReadEnabled();
const createPuzzle = authoritativePrimaryRead
  ? materializePublicDailyPuzzle
  : createCachedPublicDailyPuzzleSource(materializePublicDailyPuzzle);

const progressionTokens = createDailyProgressionTokenCodec(getDailyProgressionSecret());
const currentDailyRuntime = createDailyRuntimeService({
  resolveLegacyPlayerId: playerId => getCanonicalRuntime().requireCanonicalPlayerId(playerId),
  getCanonicalReveal: playerId => getCanonicalRevealReader().getReveal(playerId),
  createPuzzle,
  progressionTokens,
});

let archiveRuntime: ReturnType<typeof createServerArchiveBetaRuntime> | null = null;
const getArchiveRuntime = () => archiveRuntime ??= createServerArchiveBetaRuntime({ progressionTokens });
const selectRuntime = (token: string) => selectDailyProgressionRuntime(
  token, progressionTokens, currentDailyRuntime,
  getArchiveRuntime,
);
export const dailyRuntime = {
  ...currentDailyRuntime,
  getHintBundle: (token: string) => selectRuntime(token).getHintBundle(token),
  revealHint: (token: string) => selectRuntime(token).revealHint(token),
  resolveAtBat: (input: Parameters<typeof currentDailyRuntime.resolveAtBat>[0]) => selectRuntime(input.progressionToken).resolveAtBat(input),
};

export function getAuthoritativeDailyResultPuzzle(puzzleId: string, puzzleDate: string) {
  const runtime = puzzleId.startsWith('archive-beta-v1-daily-')
    ? getArchiveRuntime()
    : currentDailyRuntime;
  return runtime.getPublicPuzzle(puzzleDate);
}

async function materializePublicDailyPuzzle(date: string, publication?: () => Promise<unknown>): Promise<DailyRuntimePuzzle> {
  const source = await getMaterializedPublicDailyPuzzleSource();
  return source(date, publication);
}

function getMaterializedPublicDailyPuzzleSource(): Promise<MaterializedPublicDailyPuzzleSource> {
  materializedPublicDailyPuzzleSourcePromise ??= buildMaterializedPublicDailyPuzzleSource();
  return materializedPublicDailyPuzzleSourcePromise;
}

async function buildMaterializedPublicDailyPuzzleSource(): Promise<MaterializedPublicDailyPuzzleSource> {
  const [daily, publicSource] = await Promise.all([
    import('@initial-baseball/daily'),
    import('./publicDailyPuzzleSource'),
  ]);
  const selectCanonicalDailyPlayers = daily.createProductionCanonicalDailySelector(
    DAILY_PUZZLE_OVERRIDES,
    resolveCanonicalPlayerId,
  );

  if (authoritativePrimaryRead) {
    const [{ createServerSupabaseClient }, { createAuthoritativeOriginalPrimarySource }] = await Promise.all([
      import('./serverSupabaseClient'), import('./serverAuthoritativeOriginalPrimary'),
    ]);
    return createAuthoritativeOriginalPrimarySource(createServerSupabaseClient(), selectCanonicalDailyPlayers, undefined, requiredFrom, preparedFrom);
  }
  return publicSource.createPublicDailyPuzzleSource({
    repository: await createOptionalPublicDailyRepository(),
    selectDeterministicPlayers: selectCanonicalDailyPlayers,
  });
}

async function createOptionalPublicDailyRepository() {
  const hasUrl = Boolean(process.env.SUPABASE_URL?.trim());
  const hasKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  if (!hasUrl && !hasKey) return null;
  const [{ createServerSupabaseClient }, { createSupabaseDailyPuzzleRepository }] = await Promise.all([
    import('./serverSupabaseClient'),
    import('./supabaseDailyPuzzleRepository'),
  ]);
  return createSupabaseDailyPuzzleRepository(createServerSupabaseClient());
}

/** One authoritative frozen publication load, reused for all work in this request. */
export async function createServerPrimarySignedRuntime(
  puzzleId: string, puzzleDate: string, browserDigest: string, currentVerifiedAccount: string | null,
  publication?: () => Promise<unknown>,
) {
  if (!authoritativePrimaryRead) throw new Error('Signed Primary publication unavailable.');
  const frozenPuzzle = await materializePublicDailyPuzzle(puzzleDate, publication);
  if (frozenPuzzle.id !== puzzleId) throw new Error('Signed Primary publication unavailable.');
  return createPrimaryDailySignedRuntime({
    frozenPuzzle, browserDigest, currentVerifiedAccount, progressionTokens,
    secret: getDailyProgressionSecret(), now: () => new Date(),
    resolveLegacyPlayerId: playerId => getCanonicalRuntime().requireCanonicalPlayerId(playerId),
    getCanonicalReveal: playerId => getCanonicalRevealReader().getReveal(playerId),
  });
}
