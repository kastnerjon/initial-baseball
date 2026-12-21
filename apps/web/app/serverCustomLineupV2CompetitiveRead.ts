import 'server-only';
import { validateCustomLineupPuzzleId } from '@initial-baseball/daily';
import { createCustomLineupV2AttemptBrowserCredential } from './customNineAttemptBrowserCredential';
import { createCustomLineupV2CreatorBrowserMarker } from './customNineCreatorBrowser';
import { getDailyProgressionSecret } from './dailyProgressionSecret';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { decodeCustomActiveComparison, decodeCustomCompetitiveSnapshot,
  type CustomActiveComparison, type CustomCompetitiveSnapshot } from './customCompetitiveSnapshot';

type Environment = Record<string,string|undefined>;
type Dependencies = {
  getSecret: (environment: Environment) => string;
  read: (id: string,digest: string,environment: Environment, active?: true) => Promise<unknown>;
};
const DEFAULT: Dependencies = {
  getSecret: getDailyProgressionSecret,
  read: async (id,digest,environment,active) => {
    const result=await createServerSupabaseClient(environment).rpc(active
      ? 'custom_lineup_v2_active_comparison_v1' : 'custom_lineup_v2_competitive_snapshot_v1', {
      p_challenge_id:id,p_browser_key_digest:digest,
    });
    if (result.error !== null) throw new Error('Private Custom comparisons unavailable.');
    return result.data;
  },
};
export function isCustomLineupV2CompetitiveReadEnabled(env: Environment = process.env): boolean {
  return env.CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED==='true'
    && env.CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED==='true';
}
type Result<Snapshot> = { kind:'disabled'|'not_found'|'invalid_credential' }
  | { kind:'ready'; snapshot: Snapshot };

/** No client-selected ID or score. SQL verifies eligible admitted own result
 * and reads all peer buckets and ranking from one transaction snapshot. */
export function createServerCustomLineupV2CompetitiveRead({
  environment=process.env,dependencies=DEFAULT,
}: { environment?:Environment; dependencies?:Dependencies } = {}) {
  async function read<Snapshot>(puzzleId: unknown, cookieHeader: string | null,
    decode: (raw: unknown) => Snapshot, active?: true): Promise<Result<Snapshot>> {
    if (!isCustomLineupV2CompetitiveReadEnabled(environment)) return {kind:'disabled'};
    if (typeof puzzleId!=='string') return {kind:'not_found'};
    try { validateCustomLineupPuzzleId(puzzleId); }
    catch { return {kind:'not_found'}; }
    try {
      const secret=dependencies.getSecret(environment);
      const creator=createCustomLineupV2CreatorBrowserMarker(secret).inspect(cookieHeader,puzzleId);
      const browser=createCustomLineupV2AttemptBrowserCredential(secret).inspect(cookieHeader,puzzleId);
      if (creator!=='unmarked' || browser.kind!=='valid') return {kind:'invalid_credential'};
      const data = active
        ? await dependencies.read(puzzleId, browser.browserKeyDigest, environment, true)
        : await dependencies.read(puzzleId, browser.browserKeyDigest, environment);
      return data===null ? {kind:'invalid_credential'}
        : {kind:'ready',snapshot:decode(data)};
    } catch { throw new Error('Private Custom comparisons unavailable.'); }
  }
  return {
    read: (id: unknown, cookie: string | null): Promise<Result<CustomCompetitiveSnapshot>> =>
      read(id, cookie, decodeCustomCompetitiveSnapshot),
    readActive: (id: unknown, cookie: string | null): Promise<Result<CustomActiveComparison>> =>
      read(id, cookie, decodeCustomActiveComparison, true),
  };
}
