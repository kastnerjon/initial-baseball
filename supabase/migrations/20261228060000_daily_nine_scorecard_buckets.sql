-- Daily scorecard snapshot. Same cohort and exclusion as daily_nine_at_bat_score_buckets_v2.
-- Service role only. A missing slot has zero observations.
create function public.daily_nine_scorecard_buckets_v1(
  p_puzzle_id text, p_puzzle_date date, p_puzzle_number integer,
  p_ruleset_version text, p_excluded_result_id text
)
returns table(pitch_number smallint, points numeric, result_count bigint)
language sql stable security invoker set search_path = ''
as $$
  select r.pitch_number::smallint, r.awarded_points, count(*)
  from public.daily_at_bat_results r
  where r.puzzle_id = p_puzzle_id
    and r.puzzle_date = p_puzzle_date
    and r.puzzle_number = p_puzzle_number
    and r.ruleset_version = p_ruleset_version
    and p_ruleset_version in ('points-v3', 'points-v4')
    and r.pitch_number between 1 and 9
    and (p_excluded_result_id is null or r.attempt_id <> p_excluded_result_id)
  group by r.pitch_number, r.awarded_points
  order by r.pitch_number, r.awarded_points;
$$;
revoke all on function public.daily_nine_scorecard_buckets_v1(text,date,integer,text,text) from public, anon, authenticated, service_role;
grant execute on function public.daily_nine_scorecard_buckets_v1(text,date,integer,text,text) to service_role;
