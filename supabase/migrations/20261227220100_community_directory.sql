-- One authoritative clock, one bounded snapshot. No user-specific or unreviewed fields.
create function public.community_directory_v1() returns jsonb
language sql stable security invoker set search_path='' as $$
  with approved as materialized (
    select puzzle_id,title,byline,at_bats,first_published_at from public.community_current
    where state='public' and first_published_at<=statement_timestamp()
    order by first_published_at desc,puzzle_id limit 50
  )
  select jsonb_build_object('asOf',statement_timestamp(),'items',coalesce(jsonb_agg(
    jsonb_build_object('puzzleId',a.puzzle_id,'title',a.title,'creator',a.byline,'atBats',a.at_bats,
      'publishedAt',a.first_published_at,'plays',s.plays,'weekPlays',s.week_plays,'average',s.mean)
    order by a.first_published_at desc,a.puzzle_id),'[]'::jsonb))
  from approved a
  cross join lateral (
    select count(*) as plays,avg(points) as mean,
      count(*) filter (where created_at>=statement_timestamp()-interval '168 hours') as week_plays
    from public.custom_lineup_v2_eligible_scores_v1(a.puzzle_id)
    where created_at<=statement_timestamp()
  ) s;
$$;
revoke all on function public.community_directory_v1() from public,anon,authenticated,service_role;
grant execute on function public.community_directory_v1() to service_role;
