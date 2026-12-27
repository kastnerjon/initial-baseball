-- Isolated QA after migration. Expect fixtures > 0, exact, denied and grants_ok true.
begin read only;
with samples as materialized (
  select puzzle_id,creator_account_id,canonical_player_ids,
    public.custom_creator_report_v1(puzzle_id,creator_account_id) as report
  from public.custom_nine_issued_challenges
  where schema_version=2 and creator_account_id is not null and ruleset_version='points-v4'
  limit 50
)
select count(*) as fixtures, count(*) filter(where (report->>'total')::int=0) as empty,
  bool_and(report is not null and (report->>'total')::int=(select count(*) from public.custom_lineup_v2_eligible_scores_v1(s.puzzle_id))
    and jsonb_array_length(report->'players')=jsonb_array_length(canonical_player_ids)
    and jsonb_array_length(report->'leaders')=least(10,(report->>'total')::int)
    and not exists(select 1 from jsonb_array_elements(report->'players') with ordinality as p(item,n)
      where item->>'id' is distinct from canonical_player_ids->>((n-1)::int)
      or (item->>'average')::numeric is distinct from (select round(avg(a.awarded_points)::numeric,1)
      from public.custom_lineup_v2_eligible_scores_v1(s.puzzle_id) e
      join public.custom_nine_at_bat_results a on a.attempt_id=e.submission_id
      where a.challenge_id=s.puzzle_id and a.pitch_number=n))) as exact,
  bool_and(public.custom_creator_report_v1(puzzle_id,gen_random_uuid()) is null
    and public.custom_creator_report_v1(puzzle_id,null) is null) as denied,
  not has_function_privilege('anon','public.custom_creator_report_v1(text,uuid)','execute')
    and not has_function_privilege('authenticated','public.custom_creator_report_v1(text,uuid)','execute')
    and has_function_privilege('service_role','public.custom_creator_report_v1(text,uuid)','execute') as grants_ok
from samples s;
rollback;

with owners as (select creator_account_id as owner,(array_agg(puzzle_id))[1:40] ids
from public.custom_nine_issued_challenges where creator_account_id is not null and schema_version=2 and ruleset_version='points-v4' group by 1)
select count(*) fixtures, bool_and((r->>'total')::bigint=s.plays and (r->>'average')::numeric is not distinct from s.average and r->>'title' is not null) matches,
bool_and(not exists(select 1 from public.custom_creator_summaries_v1(gen_random_uuid(),ids))) denied
from owners cross join lateral public.custom_creator_summaries_v1(owner,ids) s
cross join lateral public.custom_creator_report_v1(s.id,owner) r;