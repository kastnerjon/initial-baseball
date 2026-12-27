-- Isolated QA only. Expect fixtures and slots > 0 and all boolean checks true.
-- Rebuild each expected bin independently from the eligible at-bat facts.
with fixtures as materialized (
  select puzzle_id, creator_account_id, canonical_player_ids,
    public.custom_creator_report_v1(puzzle_id,creator_account_id) as report
  from public.custom_nine_issued_challenges
  where schema_version=2 and ruleset_version='points-v4' and creator_account_id is not null
  order by puzzle_id limit 50
), slots as materialized (
  select f.puzzle_id, p.slot, p.id, (f.report->>'total')::integer as total,
    f.report->'players'->(p.slot::integer-1) as player
  from fixtures f cross join lateral
    jsonb_array_elements_text(f.canonical_player_ids) with ordinality as p(id,slot)
), facts as materialized (
  select f.puzzle_id,a.pitch_number,a.awarded_points
  from fixtures f
  cross join lateral public.custom_lineup_v2_eligible_scores_v1(f.puzzle_id) e
  join public.custom_nine_at_bat_results a
    on a.attempt_id=e.submission_id and a.challenge_id=f.puzzle_id
  where a.schema_version=2 and a.ruleset_version='points-v4'
), expected as (
  select s.*, (select jsonb_agg(
    (select count(*) from facts a where a.puzzle_id=s.puzzle_id
       and a.pitch_number=s.slot and a.awarded_points*2=bin) order by bin)
    from generate_series(0,8) as bins(bin)) as bins
  from slots s
)
select (select count(*) from fixtures) as fixtures, count(*) as slots,
  count(*) filter (where total=0) as empty_slots,
  count(*) filter (where (bins->>1)::integer>0) as with_half_points,
  bool_and((player->>'id' is not distinct from id)
    and (player->'histogram' is not distinct from bins)
    and (select sum(value::integer) from jsonb_array_elements_text(bins)) is not distinct from total
    and (player->>'average')::numeric is not distinct from
      (select round(avg(a.awarded_points)::numeric,1) from facts a
       where a.puzzle_id=e.puzzle_id and a.pitch_number=e.slot)) as exact,
  (select bool_and(public.custom_creator_report_v1(puzzle_id,gen_random_uuid()) is null
     and public.custom_creator_report_v1(puzzle_id,null) is null) from fixtures) as denied,
  not has_function_privilege('anon','public.custom_creator_report_v1(text,uuid)','execute')
    and not has_function_privilege('authenticated','public.custom_creator_report_v1(text,uuid)','execute')
    and has_function_privilege('service_role','public.custom_creator_report_v1(text,uuid)','execute') as grants_ok
from expected e;
