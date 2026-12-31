import 'server-only';
import { ACCOUNT_ID } from './accountGameResultsContract';
import { DISCOVER_RESULT_LIMIT, validCompletions, type DiscoverCompletions } from './discoverCompletions';
import { primarySignedCutover } from './primarySignedCohort';
import { readUnplayedEvidence } from './serverDiscoverUnplayed';
import { readAccountProgress } from './serverAccountProgress';
import { createServerSupabaseClient } from './serverSupabaseClient';

function unavailable(): never { throw new Error('Account results unavailable.'); }

// Match read_account_game_results_v1 ownership including private finishes.
// Never download scorecards or run lifetime stats just to choose a link.
export async function readDiscoverCompletions(accountId: string, unplayedOrigin?: string): Promise<DiscoverCompletions> {
  if (!ACCOUNT_ID.test(accountId)) return unavailable();
  const db = createServerSupabaseClient();
  const cutoff = primarySignedCutover();
  const signal = AbortSignal.timeout(3500);
  const [daily, custom, active, unplayed] = await Promise.all([
    cutoff !== null && db.from('primary_daily_signed_completions')
      .select('puzzle_id,puzzle_date,number:result_row->puzzle_number', { count: 'exact' })
      .eq('account_id', accountId).eq('account_bound', true).eq('ruleset_version', 'points-v4')
      .gte('puzzle_date', cutoff).limit(DISCOVER_RESULT_LIMIT).abortSignal(signal),
    process.env.CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED === 'true' && db.from('custom_result_account_links')
      .select<string, { result: { challenge_id: unknown; issued: { schema_version: number } } }>('result:custom_nine_completed_results!inner(challenge_id,issued:custom_nine_issued_challenges!inner(schema_version))',
        { count: 'exact' })
      .eq('account_id', accountId).eq('result.schema_version', 2).eq('result.ruleset_version', 'points-v4')
      .eq('result.issued.schema_version', 2).eq('result.issued.ruleset_version', 'points-v4')
      .limit(DISCOVER_RESULT_LIMIT).abortSignal(signal),
    readAccountProgress(db, accountId, cutoff, signal),
    unplayedOrigin ? readUnplayedEvidence(db, accountId, unplayedOrigin, cutoff, signal) : undefined,
  ]);
  // Fail closed even if the provider has a smaller range cap than requested.
  for (const response of [daily, custom]) {
    if (response && (response.error || !Array.isArray(response.data) || response.count !== response.data.length)) return unavailable();
  }
  const result = {
    accountId, ...(unplayed ? { unplayed } : {}),
    daily: daily ? daily.data!.map(row => ({
      puzzleId: row.puzzle_id, puzzleDate: row.puzzle_date, puzzleNumber: row.number,
    })) : [],
    custom: custom ? custom.data!.map(row => row.result?.issued?.schema_version === 2 ? row.result.challenge_id : unavailable()) : [],
  };
  if (!validCompletions(result)) return unavailable();
  if (active === undefined) return result;
  // The reads can straddle a completion. A verified finish always wins.
  const done = new Set([...result.daily.map(game => game.puzzleId), ...result.custom]);
  return { ...result, active: active === null ? null : active.filter(game => !done.has(game.id)) };
}
