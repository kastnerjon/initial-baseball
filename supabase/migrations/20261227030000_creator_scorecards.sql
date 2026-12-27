-- Owner-only, read-only report for an issued Custom lineup. No attempt creation.
create or replace function public.custom_creator_report_v1(p_puzzle_id text, p_owner uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $report$
with owned as materialized (
  select puzzle_id, display_title, issued_at, canonical_player_ids
  from public.custom_nine_issued_challenges
  where puzzle_id = p_puzzle_id and creator_account_id = p_owner
    and schema_version = 2 and ruleset_version = 'points-v4'
), eligible as materialized (
  select e.* from owned o
  cross join lateral public.custom_lineup_v2_eligible_scores_v1(o.puzzle_id) e
), correct as (
  select a.pitch_number, count(*) as hits
  from eligible e join public.custom_nine_at_bat_results a on a.attempt_id = e.submission_id
  where a.challenge_id = p_puzzle_id and a.schema_version = 2 and a.ruleset_version = 'points-v4'
    and a.resolution = 'correct'
  group by a.pitch_number
), ranked as (
  select rank() over(order by points desc) as place, points, created_at, submission_id
  from eligible order by points desc, created_at, submission_id limit 10
), leaders as (
  select r.*, case when d.display_mode='named' then d.display_name end as label
  from ranked r left join public.custom_lineup_v2_result_display_projection d
    on d.submission_id = r.submission_id
)
select jsonb_build_object(
  'title',o.display_title,'issuedAt',o.issued_at,
  'average',(select round(avg(points)::numeric,1) from eligible),
  'total',(select count(*) from eligible),
  'players',(select jsonb_agg(jsonb_build_object('id',p.id,'correct',coalesce(c.hits,0)) order by p.slot)
    from jsonb_array_elements_text(o.canonical_player_ids) with ordinality as p(id,slot)
    left join correct c on c.pitch_number=p.slot),
  'leaders',coalesce((select jsonb_agg(jsonb_build_object(
    'rank',place,'points',points,'name',label) order by points desc,created_at,submission_id) from leaders),'[]'::jsonb)
) from owned o;
$report$;
revoke all on function public.custom_creator_report_v1(text,uuid) from public, anon, authenticated;
grant execute on function public.custom_creator_report_v1(text,uuid) to service_role;

create function public.custom_creator_summaries_v1(p_owner uuid,p_ids text[])
returns table(id text, plays bigint, average numeric)
language sql stable security invoker set search_path = ''
as $summary$
  select c.puzzle_id, s.plays, s.average
  from public.custom_nine_issued_challenges c
  cross join lateral (
    select count(*) as plays, round(avg(points)::numeric,1) as average
    from public.custom_lineup_v2_eligible_scores_v1(c.puzzle_id)
  ) s
  where c.creator_account_id=p_owner and c.puzzle_id=any(p_ids)
    and cardinality(p_ids) between 1 and 40
    and c.schema_version=2 and c.ruleset_version='points-v4';
$summary$;
revoke all on function public.custom_creator_summaries_v1(uuid,text[]) from public,anon,authenticated;
grant execute on function public.custom_creator_summaries_v1(uuid,text[]) to service_role;
