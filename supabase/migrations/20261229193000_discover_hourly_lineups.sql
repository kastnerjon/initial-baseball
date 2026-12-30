-- Aggregate once per hour. Scheduling is a separate operator action after verification.
set local lock_timeout='500ms';
set local statement_timeout='15s';

create index custom_v2_recent_finishes on public.custom_nine_completed_results(created_at,challenge_id)
  where schema_version=2 and ruleset_version='points-v4';
create index themed_recent_finishes on public.daily_completed_results(created_at,puzzle_id)
  where ruleset_version='points-v4' and puzzle_id like 'daily-ed-v1-%';

-- No publication metadata, results, account identifiers or personal progress.
create table public.discover_lineup_activity (
  puzzle_id text primary key,
  plays bigint not null check (plays>0),
  position bigint not null unique check (position>0),
  as_of timestamptz not null
);
alter table public.discover_lineup_activity enable row level security;
revoke all on table public.discover_lineup_activity from public,anon,authenticated,service_role;
grant select on table public.discover_lineup_activity to service_role;

create function private.refresh_discover_lineup_activity_v1()
returns void language plpgsql security invoker set search_path='' set timezone='UTC' as $$
declare
  cutoff constant timestamptz := date_trunc('hour',statement_timestamp());
  since constant timestamptz := cutoff-interval '24 hours';
begin
  -- Serialize retries. Readers see either whole snapshot, including on rollback.
  if not pg_try_advisory_xact_lock(hashtextextended('discover_lineup_activity_v1',0)) then return; end if;
  if exists(select from public.discover_lineup_activity where as_of>cutoff) then return; end if;
  delete from public.discover_lineup_activity;
  insert into public.discover_lineup_activity(puzzle_id,plays,position,as_of)
  with active as materialized (
    select distinct challenge_id from public.custom_nine_completed_results
    where schema_version=2 and ruleset_version='points-v4' and created_at>=since and created_at<cutoff
  ), candidates as materialized (
    select c.puzzle_id,c.first_published_at as published
    from active a join public.community_current c on c.puzzle_id=a.challenge_id
    where c.state='public' and c.first_published_at<=cutoff
  ), counts as (
    -- Reuse the competition predicate, including noncreator and verified terminal facts.
    select c.puzzle_id,c.published,count(*) as plays
    from candidates c cross join lateral public.custom_lineup_v2_eligible_scores_v1(c.puzzle_id) r
    where r.created_at>=since and r.created_at<cutoff
    group by c.puzzle_id,c.published
    union all
    select p.puzzle_id,p.issued_at,count(*)
    from public.daily_completed_results r
    join public.official_daily_publications p using(puzzle_id,puzzle_date,puzzle_number,ruleset_version)
    where r.ruleset_version='points-v4' and r.puzzle_id like 'daily-ed-v1-%'
      and r.created_at>=since and r.created_at<cutoff and p.edition_number>=2
      and p.puzzle_date<=(cutoff at time zone 'America/Los_Angeles')::date and p.issued_at<=cutoff
    group by p.puzzle_id
  )
  select puzzle_id,plays,row_number() over(order by plays desc,published desc,puzzle_id),cutoff from counts;
end;
$$;
revoke all on function private.refresh_discover_lineup_activity_v1() from public,anon,authenticated,service_role;

-- Server supplies existing Discover gates. NULL IDs select issuance-bound ranked mode.
-- A disabled themed catalogue supplies an empty array. Never trust snapshot membership
-- as evidence of current listing, title, creator or admission.
create function public.discover_highlights_v1(p_first_day date,p_last_day date,p_ranked_ids text[])
returns jsonb language sql stable security invoker set search_path='' set timezone='UTC' as $$
  with eligible as not materialized (
    select c.puzzle_id,c.first_published_at as published,
      jsonb_build_object('puzzleId',c.puzzle_id,'title',c.title,'creator',c.byline,
        'creatorKey',p.creator_key,'atBats',c.at_bats,'publishedAt',c.first_published_at) as item
    from public.community_current c join public.community_lineups l using(puzzle_id)
    join public.account_profiles p on p.account_id=l.owner_id
    where c.state='public' and c.first_published_at<=statement_timestamp()
    union all
    select o.puzzle_id,o.issued_at,
      jsonb_build_object('puzzle_id',o.puzzle_id,'title',o.title,'puzzle_date',o.puzzle_date,
        'puzzle_number',o.puzzle_number,'edition_number',o.edition_number,'edition_key',o.edition_key,
        'schema_version',o.schema_version,'ruleset_version',o.ruleset_version,'competition_mode',o.competition_mode)
    from public.official_daily_publications o
    where o.edition_number>=2 and o.ruleset_version='points-v4'
      and o.puzzle_date between p_first_day and p_last_day
      and o.puzzle_date<=(statement_timestamp() at time zone 'America/Los_Angeles')::date
      and o.issued_at<=statement_timestamp()
      and case when p_ranked_ids is null then o.competition_mode='ranked'
               else o.puzzle_id=any(p_ranked_ids) end
  ), hot as materialized (
    select e.item,a.plays,a.position from public.discover_lineup_activity a
    join eligible e using(puzzle_id)
    where a.as_of<=statement_timestamp() and a.as_of>statement_timestamp()-interval '65 minutes'
    order by a.position limit 3
  )
  select case when (select count(*) from hot)>=2 then
    jsonb_build_object('kind','hot','items',(select jsonb_agg(item||jsonb_build_object('plays',plays) order by position) from hot))
  else
    jsonb_build_object('kind','recent','items',coalesce((
      select jsonb_agg(item order by published desc,puzzle_id)
      from (select * from eligible order by published desc,puzzle_id limit 3) recent
    ),'[]'::jsonb))
  end;
$$;
revoke all on function public.discover_highlights_v1(date,date,text[]) from public,anon,authenticated,service_role;
grant execute on function public.discover_highlights_v1(date,date,text[]) to service_role;
