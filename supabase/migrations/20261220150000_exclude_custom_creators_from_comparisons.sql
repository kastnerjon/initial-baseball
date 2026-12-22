-- Private Custom v2: one eligibility definition for comparisons and leaderboard.
-- No schema/data changes to existing result facts, no new browser grants.
-- This migration is source-only until separately authorized and verified.
create function public.custom_lineup_v2_eligible_scores_v1(p_challenge_id text)
returns table (submission_id text, points numeric, slot_points numeric[], created_at timestamptz)
language sql stable security invoker set search_path = ''
as $function$
with scored as materialized (
  select ab.attempt_id, count(*) as n, sum(ab.awarded_points) as total,
    array_agg(ab.awarded_points order by ab.pitch_number) as slot_points,
    jsonb_agg(jsonb_build_object(
      'pitchNumber',ab.pitch_number,'initials',ab.initials,'outcome',ab.outcome,
      'hintsRevealed',ab.hints_revealed,'wrongGuesses',ab.wrong_guesses,
      'resolution',ab.resolution) order by ab.pitch_number) as facts
  from public.custom_nine_at_bat_results ab
  where ab.challenge_id = p_challenge_id
    and ab.schema_version = 2 and ab.ruleset_version = 'points-v4'
  group by ab.attempt_id
), valid_completed as materialized (
  select done.submission_id, (done.summary ->> 'points')::numeric as points,
         done.completed_at_bats, done.created_at
  from public.custom_nine_completed_results done
  join public.custom_nine_issued_challenges issued
    on issued.puzzle_id = done.challenge_id
   and issued.schema_version = 2 and issued.ruleset_version = 'points-v4'
  where done.challenge_id = p_challenge_id
    and done.schema_version = 2 and done.ruleset_version = 'points-v4'
    and jsonb_array_length(done.completed_at_bats) = jsonb_array_length(issued.canonical_player_ids)
), noncreator as materialized (
  select ledger.attempt_id::text as submission_id,ledger.terminal_at_bats
  from public.custom_nine_attempt_states ledger
  where ledger.challenge_id = p_challenge_id
    and ledger.creator_seen is false and ledger.status = 'completed'
    and ledger.completed_at is not null
)
select done.submission_id,done.points,scored.slot_points,done.created_at
from valid_completed done
join noncreator ledger
  on ledger.submission_id = done.submission_id
 and ledger.terminal_at_bats = done.completed_at_bats
join scored on scored.attempt_id = done.submission_id
where scored.n = jsonb_array_length(done.completed_at_bats)
  and scored.total = done.points and scored.facts = done.completed_at_bats;
$function$;
revoke all on function public.custom_lineup_v2_eligible_scores_v1(text)
  from public, anon, authenticated, service_role;
grant execute on function public.custom_lineup_v2_eligible_scores_v1(text) to service_role;

create or replace function public.custom_lineup_v2_at_bat_score_buckets_v1(
  p_challenge_id text, p_pitch_number smallint, p_excluded_submission_id text default null
)
returns table (points numeric, result_count bigint)
language sql stable security invoker set search_path = ''
as $function$
  select e.slot_points[p_pitch_number],count(*)
  from public.custom_lineup_v2_eligible_scores_v1(p_challenge_id) e
  where p_pitch_number between 1 and cardinality(e.slot_points)
    and (p_excluded_submission_id is null or e.submission_id <> p_excluded_submission_id)
  group by e.slot_points[p_pitch_number] order by e.slot_points[p_pitch_number];
$function$;

create or replace function public.custom_lineup_v2_completed_score_buckets_v1(
  p_challenge_id text, p_excluded_submission_id text default null
)
returns table (points numeric, result_count bigint)
language sql stable security invoker set search_path = ''
as $function$
  select e.points,count(*) from public.custom_lineup_v2_eligible_scores_v1(p_challenge_id) e
  where p_excluded_submission_id is null or e.submission_id <> p_excluded_submission_id
  group by e.points order by e.points;
$function$;

-- One snapshot for an exact admitted guest, all N peer distributions and
-- bounded leaderboard. Self is excluded from peers, included in ranks.
-- The server verifies the signed browser credential before supplying digest.
-- No display choice defaults to Anonymous; only explicitly named rows expose a name.
create function public.custom_lineup_v2_competitive_snapshot_v1(
  p_challenge_id text, p_browser_key_digest text
)
returns jsonb language sql stable security invoker set search_path = ''
as $function$
with eligible as materialized (
  select * from public.custom_lineup_v2_eligible_scores_v1(p_challenge_id)
), own as (
  select e.* from eligible e
  join public.custom_nine_attempt_states ledger
    on ledger.challenge_id = p_challenge_id
   and ledger.browser_key_digest = p_browser_key_digest
   and ledger.attempt_id::text = e.submission_id
   and ledger.creator_seen is false
), peers as (
  select e.* from eligible e cross join own
  where e.submission_id <> own.submission_id
), buckets as (
  select 0::integer as slot, points, count(*) as result_count from peers group by points
  union all
  select s.slot::integer, s.points, count(*)
  from peers cross join lateral unnest(peers.slot_points) with ordinality as s(points,slot)
  group by s.slot,s.points
), ranked as (
  select e.*, rank() over (order by e.points desc) as place from eligible e
), top_rows as (
  select r.place,r.points,r.created_at,r.submission_id,
    case when d.display_mode = 'named' then d.display_name else null end as display_name,
    r.submission_id = own.submission_id as is_self
  from ranked r cross join own
  left join public.custom_lineup_v2_completion_displays d on d.submission_id = r.submission_id
  order by r.points desc,r.created_at,r.submission_id limit 50
)
select jsonb_build_object(
  'atBatCount',cardinality(own.slot_points),
  'ownPoints',own.points,
  'ownDisplayName',(select case when d.display_mode = 'named' then d.display_name else null end
    from public.custom_lineup_v2_completion_displays d where d.submission_id = own.submission_id),
  'ownRank',(select place from ranked where submission_id = own.submission_id),
  'eligibleCount',(select count(*) from eligible),
  'buckets',coalesce((select jsonb_agg(jsonb_build_object(
    'pitchNumber',slot,'points',points,'count',result_count) order by slot,points) from buckets),'[]'::jsonb),
  'leaderboard',coalesce((select jsonb_agg(jsonb_build_object(
    'rank',place,'points',points,'displayName',display_name,'isSelf',is_self)
    order by points desc,created_at,submission_id) from top_rows),'[]'::jsonb)
) from own;
$function$;
revoke all on function public.custom_lineup_v2_competitive_snapshot_v1(text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.custom_lineup_v2_competitive_snapshot_v1(text,text) to service_role;

-- Active play uses the same completed guest cohort as postgame. A durable
-- noncreator reservation is sufficient to read aggregates, including zero peers.
create function public.custom_lineup_v2_active_comparison_v1(
  p_challenge_id text, p_browser_key_digest text
)
returns jsonb language sql stable security invoker set search_path = ''
as $function$
with own as materialized (
  select ledger.attempt_id::text as submission_id,
    jsonb_array_length(issued.canonical_player_ids) as at_bat_count
  from public.custom_nine_attempt_states ledger
  join public.custom_nine_issued_challenges issued on issued.puzzle_id = ledger.challenge_id
  where ledger.challenge_id = p_challenge_id and ledger.browser_key_digest = p_browser_key_digest
    and ledger.creator_seen is false
    and issued.schema_version = 2 and issued.ruleset_version = 'points-v4'
), peers as materialized (
  select e.* from own
  cross join lateral public.custom_lineup_v2_eligible_scores_v1(p_challenge_id) e
  where e.submission_id <> own.submission_id
), buckets as (
  select 0::integer as slot, points, count(*) as result_count from peers group by points
  union all
  select s.slot::integer, s.points, count(*) as result_count
  from peers cross join lateral unnest(peers.slot_points) with ordinality as s(points,slot)
  group by s.slot,s.points
), top_rows as (
  select rank() over (order by peers.points desc) as place,
    peers.points, peers.created_at, peers.submission_id,
    case when d.display_mode = 'named' then d.display_name end as display_name
  from peers left join public.custom_lineup_v2_completion_displays d
    on d.submission_id = peers.submission_id
  order by peers.points desc, peers.created_at, peers.submission_id
  limit 10
)
select jsonb_build_object(
  'atBatCount', own.at_bat_count,
  'peerCount', (select count(*) from peers),
  'buckets', coalesce((select jsonb_agg(jsonb_build_object(
    'pitchNumber', slot, 'points', points, 'count', result_count) order by slot, points)
    from buckets), '[]'::jsonb),
  'leaderboard', coalesce((select jsonb_agg(jsonb_build_object(
    'rank', place, 'points', points, 'displayName', display_name, 'isSelf', false)
    order by points desc, created_at, submission_id) from top_rows), '[]'::jsonb)
) from own;
$function$;
revoke all on function public.custom_lineup_v2_active_comparison_v1(text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.custom_lineup_v2_active_comparison_v1(text,text) to service_role;
