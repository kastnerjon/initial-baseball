import 'server-only';
import { CUSTOM_LINEUP_MAX_AT_BATS, DAILY_AT_BAT_COUNT, getDailyPuzzleNumber } from '@initial-baseball/daily';
import { parseCustomLineupTitle } from '@initial-baseball/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ACCOUNT_ID, isAccountResultLineupId, resultRecord } from './accountGameResultsContract';
import { getDailyProgressionSecret } from './dailyProgressionSecret';
import { DISCOVER_RESULT_LIMIT, type AccountProgress } from './discoverCompletions';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { createPrimaryDailyAccountCheckpointCodec } from './primaryDailyAccountCheckpoint';
import { primaryDailyAccountCheckpointsEnabled, PRIMARY_PLAY_WINDOW_MS } from './primaryDailyAccountCheckpointService';
import { canonicalCustomAttemptsEnabled } from './serverCanonicalCustomAttempt';
import { createCustomLineupV2ProgressionTokens, CUSTOM_NINE_SESSION_DATE } from './serverCustomProgression';

type Row = Record<string, unknown>;
const invalid = () => new Error('Account progress unavailable.');
const DAILY = 'account_id,puzzle_id,puzzle_date,ruleset_version,purpose,attempt_id,started_at,revision,progression_token';
// The immutable issuance constraint guarantees consecutive pitch numbers.
// Select only the ordinals, never the roster, initials or hint values.
const slots = Array.from({ length: CUSTOM_LINEUP_MAX_AT_BATS }, (_, i) => 'slot' + i);
const ordinals = slots.map((name, i) => name + ':clue_snapshot->pitches->' + i + '->pitchNumber');
const CUSTOM = 'challenge_id,result_account_id,result_account_bound,result_account_verified_revision,revision,'
  + 'canonical_account_attempt,creator_seen,status,current_progression_token,'
  + 'issued:custom_nine_issued_challenges(puzzle_id,schema_version,ruleset_version,creator_account_id,'
  + 'display_title,strike_limit,' + ordinals.join(',') + ')';

function dailyGame(row: Row, owner: string, cutoff: string, today: string, since: number,
  codec: ReturnType<typeof createPrimaryDailyAccountCheckpointCodec>): AccountProgress {
  const { puzzle_id: id, puzzle_date: date, attempt_id: attemptId, revision } = row;
  if (row.account_id !== owner || row.purpose !== 'ranked' || row.ruleset_version !== 'points-v4'
    || !isAccountResultLineupId(id) || !id.startsWith('daily-') || typeof date !== 'string'
    || date !== id.slice(6,16) || date < cutoff || date > today || typeof attemptId !== 'string'
    || typeof row.progression_token !== 'string' || typeof row.started_at !== 'string'
    || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1 || revision > 27) throw invalid();
  const { proof, claims } = codec.inspect(row.progression_token, {
    verifiedAccountId: owner, purpose: 'ranked', puzzleId: id, attemptId,
  });
  // Each confirmed guess advances one revision. A strikeout's last guess
  // is already counted in wrongGuesses. Local hints do not create a revision.
  const actions = proof.atBats.reduce((n, fact) =>
    n + fact.wrongGuesses + (fact.resolution === 'strikeout' ? 0 : 1), Number(claims.strikeCount));
  if (!proof.checkpointed || proof.startedAt !== Date.parse(row.started_at) || proof.startedAt < since
    || claims.completed || revision !== actions) throw invalid();
  return { id, date, title: 'Daily Nine #' + getDailyPuzzleNumber(date),
    at: claims.pitchNumber, total: DAILY_AT_BAT_COUNT, state: 'active' };
}

function customGame(row: Row, owner: string, codec: ReturnType<typeof createCustomLineupV2ProgressionTokens>): AccountProgress {
  const { challenge_id: id, issued, revision } = row;
  if (row.result_account_id !== owner || row.result_account_bound !== true || row.canonical_account_attempt !== true
    || row.creator_seen !== false || row.status !== 'active' || typeof revision !== 'number'
    || !Number.isSafeInteger(revision) || revision < 1 || row.result_account_verified_revision !== revision
    || !isAccountResultLineupId(id) || !id.startsWith('custom-lineup-v2-') || typeof row.current_progression_token !== 'string'
    || !resultRecord(issued) || issued.puzzle_id !== id || issued.schema_version !== 2 || issued.ruleset_version !== 'points-v4'
    || issued.creator_account_id === owner || (issued.creator_account_id !== null
      && (typeof issued.creator_account_id !== 'string' || !ACCOUNT_ID.test(issued.creator_account_id)))) throw invalid();
  const total = slots.filter(name => issued[name] !== null).length;
  if (!total || slots.some((name,i) => issued[name] !== (i < total ? i + 1 : null))) throw invalid();
  const claims = codec.verify(row.current_progression_token);
  const cap = issued.strike_limit;
  // Do not fetch prior answers or facts to build a link. Each previous batter
  // consumed at least one action, at most the strike limit plus four hints.
  const prior = claims.pitchNumber - 1;
  const priorActions = revision - claims.strikeCount - claims.revealCount;
  if (claims.puzzleId !== id || claims.puzzleDate !== CUSTOM_NINE_SESSION_DATE || claims.rulesetVersion !== 'points-v4'
    || claims.completed || claims.pitchNumber > total || (cap !== 1 && cap !== 2 && cap !== 3)
    || claims.strikeCount >= cap || claims.outCount > prior
    || priorActions < prior || priorActions > prior * (cap + 4)) throw invalid();
  const title = parseCustomLineupTitle(issued.display_title);
  return { id, date: null, title: title.ok ? title.title : 'Custom Lineup', at: claims.pitchNumber, total, state: 'active' };
}

// Only for verified account navigation. Opening a link must still go through
// game-context, rebind/restore and the normal signed action and write checks.
export async function readAccountProgress(db: Pick<SupabaseClient, 'from'>, owner: string, cutoff: string | null,
  signal: AbortSignal): Promise<AccountProgress[] | null | undefined> {
  const primary = cutoff !== null && primaryDailyAccountCheckpointsEnabled();
  const custom = process.env.CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED === 'true' && canonicalCustomAttemptsEnabled();
  if (!primary && !custom) return undefined;
  if (!ACCOUNT_ID.test(owner)) throw invalid();
  try {
    const now = new Date();
    const since = now.getTime() - PRIMARY_PLAY_WINDOW_MS;
    const today = getPacificDailyDateString(now);
    const [checkpoints, attempts] = await Promise.all([
      primary && db.from('primary_daily_account_checkpoints').select<string, Row>(DAILY, { count: 'exact' })
        .eq('account_id', owner).eq('ruleset_version','points-v4').eq('purpose','ranked')
        .gte('puzzle_date', cutoff).lte('puzzle_date', today).gte('started_at', new Date(since).toISOString())
        .is('terminal_at_bats', null).is('terminal_browser_digest', null)
        .order('updated_at', { ascending: false }).limit(DISCOVER_RESULT_LIMIT).abortSignal(signal),
      custom && db.from('custom_nine_attempt_states').select<string, Row>(CUSTOM, { count: 'exact' })
        .eq('result_account_id', owner).eq('canonical_account_attempt', true).eq('result_account_bound', true)
        .eq('creator_seen', false).eq('status', 'active').gt('revision', 0)
        .order('updated_at', { ascending: false }).limit(DISCOVER_RESULT_LIMIT).abortSignal(signal),
    ]);
    for (const reply of [checkpoints, attempts]) {
      if (reply && (reply.error || !Array.isArray(reply.data) || reply.data.length !== reply.count
        || reply.data.length > DISCOVER_RESULT_LIMIT)) throw invalid();
    }
    const games: AccountProgress[] = [];
    const secret = getDailyProgressionSecret();
    if (checkpoints && cutoff !== null) {
      const codec = createPrimaryDailyAccountCheckpointCodec(secret);
      for (const row of checkpoints.data!) games.push(dailyGame(row, owner, cutoff, today, since, codec));
    }
    if (attempts) {
      const codec = createCustomLineupV2ProgressionTokens(secret);
      for (const row of attempts.data!) games.push(customGame(row, owner, codec));
    }
    if (signal.aborted || new Set(games.map(g => g.id)).size !== games.length) throw invalid();
    return games;
  } catch {
    // Keep verified finishes usable. A failed or partial read proves nothing about progress.
    return null;
  }
}
