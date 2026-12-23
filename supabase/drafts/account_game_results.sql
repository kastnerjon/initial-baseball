-- DRAFT: one account history read contract, not a new result store.
-- Each underlying gameplay authority retains its immutable terminal facts.
-- The server supplies the freshly verified account UUID. No public EXECUTE.
create function public.read_account_game_results_v1(
  p_account_id uuid, p_before_at timestamptz default null,
  p_before_source text default null, p_before_result_id text default null,
  p_lineup_id text default null
)
returns table (
  result_source text, result_id text, lineup_id text, lineup_date date,
  ruleset_version text, recorded_at timestamptz, points numeric,
  maximum_points numeric, lineup_length integer, strikeouts integer,
  population_admitted boolean, lineup_title text, lineup_number integer,
  terminal_facts jsonb, strike_limit integer, history_games bigint, history_points numeric,
  history_maximum_points numeric, history_at_bats bigint, history_strikeouts bigint
)
language sql stable security invoker set search_path='' as $read$
  with owned as (
    select 'custom_v2'::text as result_source, r.submission_id as result_id,
      r.challenge_id as lineup_id, null::date as lineup_date, r.ruleset_version,
      r.created_at as recorded_at, r.summary, coalesce(admission.admitted,true) as population_admitted,
      coalesce(i.display_title,'Custom Lineup') as lineup_title, null::integer as lineup_number,
      r.completed_at_bats as terminal_facts, coalesce(i.strike_limit,3)::integer as strike_limit
    from public.custom_result_account_links l
    join public.custom_nine_completed_results r on r.submission_id=l.submission_id
    left join public.custom_account_competition_admissions admission on admission.submission_id=r.submission_id
    join public.custom_nine_issued_challenges i on i.puzzle_id=r.challenge_id and i.schema_version=2
      and i.ruleset_version=r.ruleset_version
    where l.account_id=p_account_id and r.schema_version=2
      and (p_lineup_id is null or r.challenge_id=p_lineup_id)
    union all
    select 'primary_signed'::text, c.submission_id, c.puzzle_id,c.puzzle_date,
      c.ruleset_version,c.created_at,c.result_row->'summary',c.eligible,
      'Daily Nine'::text,(c.result_row->>'puzzle_number')::integer,c.result_row->'completed_at_bats',3
    from public.primary_daily_signed_completions c
    where c.account_id=p_account_id and c.account_bound
      and (p_lineup_id is null or c.puzzle_id=p_lineup_id)
  ), totals as (
    select count(*) as games, coalesce(sum((summary->>'points')::numeric),0) as points,
      coalesce(sum((summary->>'maximumPoints')::numeric),0) as maximum_points,
      coalesce(sum((summary->>'totalAtBats')::integer),0) as at_bats,
      coalesce(sum((summary->>'strikeouts')::integer),0) as strikeouts
    from owned
  )
  select o.result_source,o.result_id,o.lineup_id,o.lineup_date,o.ruleset_version,o.recorded_at,
    (o.summary->>'points')::numeric,(o.summary->>'maximumPoints')::numeric,
    (o.summary->>'totalAtBats')::integer,(o.summary->>'strikeouts')::integer,o.population_admitted,
    o.lineup_title,o.lineup_number,o.terminal_facts,o.strike_limit,t.games,t.points,t.maximum_points,t.at_bats,t.strikeouts
  from owned o cross join totals t
  where p_account_id is not null and (p_lineup_id is null or
    (p_before_at is null and p_before_source is null and p_before_result_id is null)) and (
    (p_before_at is null and p_before_source is null and p_before_result_id is null)
    or (p_before_at is not null and isfinite(p_before_at)
      and p_before_source in ('custom_v2','primary_signed')
      and p_before_result_id is not null
      and (o.recorded_at,o.result_source,o.result_id)<(p_before_at,p_before_source,p_before_result_id))
  )
  order by case when p_lineup_id is not null then o.population_admitted end desc,
    o.recorded_at desc,o.result_source desc,o.result_id desc
  limit case when p_lineup_id is null then 51 else 1 end;
$read$;
revoke all on function public.read_account_game_results_v1(uuid,timestamptz,text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.read_account_game_results_v1(uuid,timestamptz,text,text,text) to service_role;
comment on function public.read_account_game_results_v1(uuid,timestamptz,text,text,text) is
  'Private cross-lineup account history. Only verified immutable ownership. Population admission is not current public leaderboard eligibility. No account IDs, browser digests or hidden answers returned.';

-- DRAFT: exact completed account readback across devices. Resolve the internal
-- browser capability inside SQL only, through the same verified result link,
-- terminal facts and eligibility authority; never expose or mint the digest.
create function public.read_account_custom_completed_snapshot_v1(
  p_account_id uuid,p_challenge_id text,p_submission_id text
) returns jsonb language sql stable security invoker set search_path='' as $snapshot$
  select public.custom_lineup_v2_competitive_snapshot_v1(r.challenge_id,a.browser_key_digest)
  from public.custom_result_account_links l
  join public.custom_nine_completed_results r on r.submission_id=l.submission_id
  join public.custom_nine_attempt_states a on a.attempt_id::text=r.submission_id
    and a.challenge_id=r.challenge_id and a.status='completed' and a.completed_at is not null
    and a.terminal_at_bats=r.completed_at_bats and a.creator_seen is false
    and a.result_account_bound and a.result_account_id=l.account_id
    and a.result_account_verified_revision=a.revision
  where l.account_id=p_account_id and r.challenge_id=p_challenge_id
    and r.submission_id=p_submission_id and r.schema_version=2 and r.ruleset_version='points-v4'
    and exists (select 1 from public.custom_lineup_v2_eligible_scores_v1(p_challenge_id) e
      where e.submission_id=r.submission_id);
$snapshot$;
revoke all on function public.read_account_custom_completed_snapshot_v1(uuid,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.read_account_custom_completed_snapshot_v1(uuid,text,text) to service_role;
