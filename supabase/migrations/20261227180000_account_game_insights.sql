-- Append lifetime account insights to the existing paged history in one snapshot.
-- Only server Auth supplies the account. Player IDs for missing decade hints
-- stay on the server for canonical lookup and never enter the HTTP contract.
create function public.read_account_game_insights_v1(
  p_account_id uuid, p_before_at timestamptz, p_before_source text,
  p_before_result_id text, p_daily boolean, p_custom boolean
) returns jsonb language sql stable security invoker set search_path='' as $read$
with page as materialized (
  select * from public.read_account_game_results_v1(
    p_account_id,p_before_at,p_before_source,p_before_result_id,null)
), owned as materialized (
  select 'primary_signed' as src,c.submission_id as id,c.puzzle_id as puzzle,
    c.puzzle_date as day,(c.result_row->>'puzzle_number')::integer as num,
    c.result_row->'completed_at_bats' as facts,
    coalesce(s.clue_snapshot,(
      select e.prepared_snapshot->'clueSnapshot' from public.daily_editorial_puzzles e
      where e.puzzle_date=c.puzzle_date
        and e.puzzle_number=(c.result_row->>'puzzle_number')::integer
        and e.prepared_snapshot->>'puzzleId'=c.puzzle_id
      order by e.revision desc limit 1
    )) as clues, c.eligible and p_daily as compare
  from public.primary_daily_signed_completions c
  left join public.original_primary_snapshots s on s.puzzle_id=c.puzzle_id
    and s.puzzle_date=c.puzzle_date and s.ruleset_version=c.ruleset_version
    and s.puzzle_number=(c.result_row->>'puzzle_number')::integer
  where c.account_id=p_account_id and c.account_bound and c.ruleset_version='points-v4'
  union all
  select 'custom_v2',r.submission_id,r.challenge_id,null,null,r.completed_at_bats,
    i.clue_snapshot,p_custom
  from public.custom_result_account_links l
  join public.custom_nine_completed_results r on r.submission_id=l.submission_id
  join public.custom_nine_issued_challenges i on i.puzzle_id=r.challenge_id
    and i.schema_version=2 and i.ruleset_version=r.ruleset_version
  where l.account_id=p_account_id and r.schema_version=2 and r.ruleset_version='points-v4'
), slots as (
  select f->>'outcome' as outcome, pitch->>'canonicalPlayerId' as player,
    pitch->'hintValues'->>hint.idx as decade
  from owned o
  cross join lateral jsonb_array_elements(o.facts) f
  cross join lateral (select o.clues->'pitches'->((f->>'pitchNumber')::int-1) as pitch) c
  left join lateral (
    select ord::int-1 as idx
    from jsonb_array_elements(o.clues->'hintLayout') with ordinality h(item,ord)
    where item->>'hintType'='main_decade' limit 1
  ) hint on true
  where pitch->>'pitchNumber'=f->>'pitchNumber' and pitch->>'initials'=f->>'initials'
), eras as (
  select case when decade ~ '^[12][0-9]{2}0s$' then decade end as decade,
    case when coalesce(decade,'') !~ '^[12][0-9]{2}0s$' then player end as "playerId",
    count(*) as ab,count(*) filter(where outcome<>'K') as guessed,
    sum(case outcome when 'K' then 0 when 'BB' then 0.5 when '1B' then 1
      when '2B' then 2 when '3B' then 3 when 'HR' then 4 end) as points
  from slots group by 1,2
), compatible as (
  select distinct src,puzzle,day,num from owned where compare
), scores as (
  select g.src,g.puzzle,g.day,g.num,d.submission_id,(d.summary->>'points')::numeric as pts
  from compatible g join public.daily_completed_results d on d.puzzle_id=g.puzzle
    and d.puzzle_date=g.day and d.puzzle_number=g.num and d.ruleset_version='points-v4'
  where g.src='primary_signed'
  union all
  select g.src,g.puzzle,g.day,g.num,r.submission_id,r.points
  from (select * from compatible where src='custom_v2') g
  cross join lateral public.custom_lineup_v2_eligible_scores_v1(g.puzzle) r
), standings as (
  select *,rank() over w as place,
    count(*) over (partition by src,puzzle,day,num) as total
  from scores window w as (partition by src,puzzle,day,num order by pts desc)
), ranked as (
  -- Rank counts strictly higher scores. Percentile includes ties, excludes self.
  select o.src,o.id,s.place,s.total,100.0*(s.total-s.place)/(s.total-1) as pct
  from owned o join standings s on s.src=o.src and s.puzzle=o.puzzle
    and s.day is not distinct from o.day and s.num is not distinct from o.num
    and s.submission_id=o.id
  where o.compare and s.total>1
)
select jsonb_build_object(
  'rows',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('rank',
    case when r.place is not null then jsonb_build_object('place',r.place,'total',r.total) end)
    order by p.recorded_at desc,p.result_source desc,p.result_id desc)
    from page p left join ranked r on r.src=p.result_source and r.id=p.result_id),'[]'),
  'groups',coalesce((select jsonb_agg(to_jsonb(e)) from eras e),'[]'),
  'avgPercentile',(select avg(pct) from ranked),'comparedGames',(select count(*) from ranked));
$read$;
revoke all on function public.read_account_game_insights_v1(uuid,timestamptz,text,text,boolean,boolean)
  from public,anon,authenticated;
grant execute on function public.read_account_game_insights_v1(uuid,timestamptz,text,text,boolean,boolean)
  to service_role;
