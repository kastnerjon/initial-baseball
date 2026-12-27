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
), scores as (
  select a.pitch_number, round(avg(a.awarded_points)::numeric,1) as average, count(*) as plays,
    -- Same half-point indexes as the player scorecard. No second scan or per-slot reads.
    jsonb_build_array(
      count(*) filter (where a.awarded_points=0),
      count(*) filter (where a.awarded_points=0.5),
      count(*) filter (where a.awarded_points=1), 0,
      count(*) filter (where a.awarded_points=2), 0,
      count(*) filter (where a.awarded_points=3), 0,
      count(*) filter (where a.awarded_points=4)
    ) as histogram,
    bool_and(coalesce(a.awarded_points in (0,0.5,1,2,3,4), false)) as valid
  from eligible e join public.custom_nine_at_bat_results a on a.attempt_id = e.submission_id
  where a.challenge_id = p_puzzle_id and a.schema_version = 2 and a.ruleset_version = 'points-v4'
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
  'username',(select display_alias from public.account_profiles where account_id=p_owner and not show_anonymous),
  'title',o.display_title,'issuedAt',o.issued_at,
  'average',(select round(avg(points)::numeric,1) from eligible),
  'total',(select count(*) from eligible),
  'players',(select jsonb_agg(jsonb_build_object(
      'id',p.id,'average',case when c.plays=(select count(*) from eligible) then c.average end,
      'histogram',case
        when not exists (select 1 from eligible) then '[0,0,0,0,0,0,0,0,0]'::jsonb
        when c.valid and c.plays=(select count(*) from eligible) then c.histogram
      end) order by p.slot)
    from jsonb_array_elements_text(o.canonical_player_ids) with ordinality as p(id,slot)
    left join scores c on c.pitch_number=p.slot),
  'leaders',coalesce((select jsonb_agg(jsonb_build_object(
    'rank',place,'points',points,'name',label) order by points desc,created_at,submission_id) from leaders),'[]'::jsonb)
) from owned o;
$report$;
revoke all on function public.custom_creator_report_v1(text,uuid) from public, anon, authenticated;
grant execute on function public.custom_creator_report_v1(text,uuid) to service_role;
