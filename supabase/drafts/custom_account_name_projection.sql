-- DRAFT ONLY: use the same account profile for Custom and Daily names.
-- Preserve the admitted score population, browser capability, and creator gate.
-- No new canonical result facts, backfill or account claims.
create view public.custom_lineup_v2_result_display_projection
with (security_invoker=true) as
select r.submission_id,
  case when a.result_account_bound then
    case when p.show_anonymous is false and p.display_alias is not null then 'named' else 'anonymous' end
  else d.display_mode end as display_mode,
  case when a.result_account_bound then
    case when p.show_anonymous is false then p.display_alias else null end
  else d.display_name end as display_name
from public.custom_nine_completed_results r
join public.custom_nine_attempt_states a on a.attempt_id::text=r.submission_id
  and a.challenge_id=r.challenge_id and a.status='completed'
  and a.terminal_at_bats=r.completed_at_bats and a.creator_seen is false
left join public.custom_result_account_links l on l.submission_id=r.submission_id
  and l.account_id=a.result_account_id and a.result_account_bound
  and a.result_account_verified_revision=a.revision
left join public.account_profiles p on p.account_id=l.account_id
left join public.custom_lineup_v2_completion_displays d on d.submission_id=r.submission_id
where r.schema_version=2 and r.ruleset_version='points-v4'
  and (a.result_account_bound or d.submission_id is not null);
revoke all on public.custom_lineup_v2_result_display_projection from public,anon,authenticated,service_role;
grant select on public.custom_lineup_v2_result_display_projection to service_role;
comment on view public.custom_lineup_v2_result_display_projection is
  'Private presentation projection. Bound or tombstoned account results never use a per-game guest name. No new authority or population membership.';

create or replace function public.custom_lineup_v2_competitive_snapshot_v1(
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
  left join public.custom_lineup_v2_result_display_projection d on d.submission_id = r.submission_id
  order by r.points desc,r.created_at,r.submission_id limit 50
)
select jsonb_build_object(
  'atBatCount',cardinality(own.slot_points),
  'ownPoints',own.points,
  'ownDisplayName',(select case when d.display_mode = 'named' then d.display_name else null end
    from public.custom_lineup_v2_result_display_projection d where d.submission_id = own.submission_id),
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
create or replace function public.custom_lineup_v2_active_comparison_v1(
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
  from peers left join public.custom_lineup_v2_result_display_projection d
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

create or replace function public.read_custom_lineup_v2_completion_display(
  p_challenge_id text,
  p_browser_key_digest text
)
returns table (display_mode text, display_name text)
language plpgsql
volatile
security invoker
set search_path = ''
as $function$
declare
  v_attempt public.custom_nine_attempt_states%rowtype;
  v_count integer;
begin
  -- Never disclose whether another browser/challenge has completed a score.
  if p_challenge_id is null
    or p_challenge_id !~ '^custom-lineup-v2-[0-9a-f-]{36}$'
    or p_browser_key_digest is null
    or p_browser_key_digest !~ '^[0-9a-f]{64}$' then
    return;
  end if;

  -- Same lock order as completion admission, sticky creator marker and
  -- display write: avoid racing a new exclusion across a read/return boundary.
  select * into v_attempt
  from public.custom_nine_attempt_states a
  where a.challenge_id = p_challenge_id
    and a.browser_key_digest = p_browser_key_digest
  for update;
  if not found or v_attempt.creator_seen
    or v_attempt.status <> 'completed'
    or v_attempt.completed_at is null
    or jsonb_typeof(v_attempt.terminal_at_bats) is distinct from 'array' then
    return;
  end if;
  v_count := jsonb_array_length(v_attempt.terminal_at_bats);
  if v_count not between 1 and 10 then return; end if;

  return query
    select d.display_mode, d.display_name
    from public.custom_lineup_v2_result_display_projection d
    join public.custom_nine_completed_results r
      on r.submission_id = d.submission_id
      and r.challenge_id = p_challenge_id
      and r.schema_version = 2
      and r.ruleset_version = 'points-v4'
      and r.completed_at_bats = v_attempt.terminal_at_bats
    where d.submission_id = v_attempt.attempt_id::text
      -- Mirror the writer's score-integrity gate even after an approved name
      -- was saved: corrupt awarded-point totals must fail closed on readback.
      and (r.summary ->> 'points')::numeric = (
        select coalesce(sum(ab.awarded_points), 0)
        from public.custom_nine_at_bat_results ab
        where ab.attempt_id = v_attempt.attempt_id::text
          and ab.challenge_id = p_challenge_id
          and ab.schema_version = 2
          and ab.ruleset_version = 'points-v4'
      )
      and (select count(*) from public.custom_nine_at_bat_results ab
        where ab.attempt_id = v_attempt.attempt_id::text
          and ab.challenge_id = p_challenge_id
          and ab.schema_version = 2
          and ab.ruleset_version = 'points-v4') = v_count
      and not exists (
        select 1 from jsonb_array_elements(v_attempt.terminal_at_bats)
          with ordinality as fact(value, slot)
        left join public.custom_nine_at_bat_results ab
          on ab.attempt_id = v_attempt.attempt_id::text
          and ab.challenge_id = p_challenge_id
          and ab.schema_version = 2
          and ab.ruleset_version = 'points-v4'
          and ab.pitch_number = fact.slot::integer
        where ab.attempt_id is null
          or ab.initials is distinct from fact.value ->> 'initials'
          or ab.outcome is distinct from fact.value ->> 'outcome'
          or ab.hints_revealed is distinct from (fact.value ->> 'hintsRevealed')::smallint
          or ab.wrong_guesses is distinct from (fact.value ->> 'wrongGuesses')::smallint
          or ab.resolution is distinct from fact.value ->> 'resolution'
      );
end;
$function$;

revoke all on function public.read_custom_lineup_v2_completion_display(
  text, text
) from public, anon, authenticated, service_role;
grant execute on function public.read_custom_lineup_v2_completion_display(
  text, text
) to service_role;

comment on function public.read_custom_lineup_v2_completion_display(
  text, text
) is
  'Service-role-only, challenge-and-browser-key scoped first-result display readback. Locks same attempt as creator exclusion and admission. Returns only named/Anonymous text; no score, ID, clue or public access. Requires separately verified signed cookie and default-OFF HTTP gates.';

create or replace function public.record_custom_lineup_v2_completion_display(
  p_challenge_id text,
  p_browser_key_digest text,
  p_display_mode text,
  p_display_name text
)
returns table (created boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  v_attempt public.custom_nine_attempt_states%rowtype;
  v_count integer;
  v_created integer;
  v_existing_mode text;
  v_existing_name text;
begin
  -- Validate names and intent before touching private data. Server callers
  -- must additionally run parseCompletionDisplayName (JS UTF-16 policy).
  if p_challenge_id is null
    or p_challenge_id !~ '^custom-lineup-v2-[0-9a-f-]{36}$'
    or p_browser_key_digest is null
    or p_browser_key_digest !~ '^[0-9a-f]{64}$'
    or p_display_mode is null
    or not (p_display_mode in ('named', 'anonymous'))
    or (p_display_mode = 'anonymous' and p_display_name is not null)
    or (p_display_mode = 'named' and (
      p_display_name is null or p_display_name <> btrim(p_display_name)
      or char_length(p_display_name) not between 1 and 32
      or octet_length(p_display_name) > 96
      or p_display_name ~ '[[:cntrl:]]'
    )) then
    raise exception 'Invalid Custom completion display choice.'
      using errcode = '22023';
  end if;

  -- Exact challenge-scoped random browser capability; never accept a caller-
  -- supplied submission_id. Serialize with the pre-existing admission RPC
  -- and sticky creator recognition under the SAME attempt row lock.
  select * into v_attempt
  from public.custom_nine_attempt_states a
  where a.challenge_id = p_challenge_id
    and a.browser_key_digest = p_browser_key_digest
  for update;
  if not found
    or v_attempt.creator_seen
    or v_attempt.result_account_bound
    or v_attempt.status <> 'completed'
    or v_attempt.completed_at is null
    or jsonb_typeof(v_attempt.terminal_at_bats) is distinct from 'array' then
    raise exception 'Custom completion display is not eligible.'
      using errcode = '22023';
  end if;
  v_count := jsonb_array_length(v_attempt.terminal_at_bats);
  if v_count not between 1 and 10
    or not exists (
      select 1 from public.custom_nine_completed_results result
      where result.submission_id = v_attempt.attempt_id::text
        and result.challenge_id = p_challenge_id
        and result.schema_version = 2
        and result.ruleset_version = 'points-v4'
        and result.completed_at_bats = v_attempt.terminal_at_bats
        -- A matching terminal fact does not by itself establish the accepted
        -- awarded-point sum. Defense in depth against a privileged partial or
        -- inconsistent score insertion that bypassed the atomic admission RPC.
        and (result.summary ->> 'points')::numeric = (
          select coalesce(sum(ab.awarded_points), 0)
          from public.custom_nine_at_bat_results ab
          where ab.attempt_id = v_attempt.attempt_id::text
            and ab.challenge_id = p_challenge_id
            and ab.schema_version = 2
            and ab.ruleset_version = 'points-v4'
        )
    )
    or (select count(*) from public.custom_nine_at_bat_results ab
      where ab.attempt_id = v_attempt.attempt_id::text
        and ab.challenge_id = p_challenge_id
        and ab.schema_version = 2
        and ab.ruleset_version = 'points-v4') <> v_count
    or exists (
      select 1
      from jsonb_array_elements(v_attempt.terminal_at_bats)
        with ordinality as fact(value, slot)
      left join public.custom_nine_at_bat_results ab
        on ab.attempt_id = v_attempt.attempt_id::text
        and ab.challenge_id = p_challenge_id
        and ab.schema_version = 2
        and ab.ruleset_version = 'points-v4'
        and ab.pitch_number = fact.slot::integer
      where ab.attempt_id is null
        or ab.initials is distinct from fact.value ->> 'initials'
        or ab.outcome is distinct from fact.value ->> 'outcome'
        or ab.hints_revealed is distinct from (fact.value ->> 'hintsRevealed')::smallint
        or ab.wrong_guesses is distinct from (fact.value ->> 'wrongGuesses')::smallint
        or ab.resolution is distinct from fact.value ->> 'resolution'
    ) then
    raise exception 'Custom completion display requires an admitted first result.'
      using errcode = '22023';
  end if;

  insert into public.custom_lineup_v2_completion_displays (
    submission_id, display_mode, display_name
  ) values (v_attempt.attempt_id::text, p_display_mode, p_display_name)
  on conflict (submission_id) do nothing;
  get diagnostics v_created = row_count;

  if v_created = 1 then
    return query select true;
    return;
  end if;

  select d.display_mode, d.display_name
    into v_existing_mode, v_existing_name
  from public.custom_lineup_v2_completion_displays d
  where d.submission_id = v_attempt.attempt_id::text;
  if not found
    or v_existing_mode is distinct from p_display_mode
    or v_existing_name is distinct from p_display_name then
    raise exception 'Conflicting Custom completion display choice.'
      using errcode = '23505';
  end if;
  return query select false;
end;
$function$;

revoke all on function public.record_custom_lineup_v2_completion_display(
  text, text, text, text
) from public, anon, authenticated, service_role;
grant execute on function public.record_custom_lineup_v2_completion_display(
  text, text, text, text
) to service_role;

comment on function public.record_custom_lineup_v2_completion_display(
  text, text, text, text
) is
  'Service-only SECURITY DEFINER, challenge-and-browser-bound first-write-wins display/Anonymous choice. Caller has EXECUTE but no direct table INSERT. Locks the first-attempt row, checks full admission and returns only created status. No public HTTP, account nickname or scoring admission.';
