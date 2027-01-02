-- Extend the existing hourly snapshot. Keep the schedule, v1 shortlist and
-- publication/result authorities unchanged. Refresh before switching readers.
set local lock_timeout='500ms';
set local statement_timeout='15s';

create index primary_recent_finishes on public.daily_completed_results(created_at,puzzle_id)
  where ruleset_version='points-v4' and puzzle_id like 'daily-%-editorial-%';

-- Match the original archive's metadata proofs, never a date-only receipt or
-- editorial record ID. Gameplay still verifies the complete immutable puzzle.
-- Publication for a primary is Pacific rollover, not the advance preparation.
create function public.discover_primary_publications_v1(p_as_of timestamptz)
returns table(puzzle_id text,puzzle_date date,puzzle_number integer,ruleset_version text,published timestamptz)
language sql stable security invoker set search_path='' set timezone='UTC' set datestyle='ISO, YMD' as $$
  with policy as materialized (
    select public.original_primary_prepared_cutoff() as prepared_from
  ), editorial as materialized (
    select e.puzzle_date,e.puzzle_number,e.status,e.revision,e.sealed_snapshot_date,
      e.puzzle_date>=p.prepared_from as prepared,
      e.prepared_snapshot is null as no_snapshot,
      e.prepared_snapshot->>'puzzleId' as prepared_id,
      e.prepared_snapshot @> jsonb_build_object('schemaVersion',1,'rulesetVersion','points-v4',
        'puzzleDate',e.puzzle_date,'puzzleNumber',e.puzzle_number,'editorialRevision',e.revision) as exact_revision,
      -- Parse with silent JSON path errors so an invalid calendar value
      -- excludes only this publication, even on PostgreSQL 15.
      case when e.prepared_snapshot->>'preparedAt' ~ 'T.*(Z|[+-][0-9]{2}:[0-9]{2})$'
        then (jsonb_path_query_first(e.prepared_snapshot,'strict $.preparedAt.datetime()','{}',true)#>>'{}')::timestamptz
      end as prepared_at
    from public.daily_editorial_puzzles e cross join policy p
    where p_as_of<=statement_timestamp()
      and e.puzzle_date between date '2026-04-27' and (p_as_of at time zone 'America/Los_Angeles')::date
      and e.puzzle_number=e.puzzle_date-date '2026-04-27'+1
      and e.id='daily-'||e.puzzle_date::text||'-v1' and e.version=1 and e.lineup_contract_version=1
      and ((e.status='scheduled' and e.published_at is null)
        or (e.status='published' and isfinite(e.published_at) and e.published_at<=p_as_of))
  ), proven as (
    select s.puzzle_id,e.puzzle_date,e.puzzle_number
    from editorial e join public.original_primary_snapshots s on s.puzzle_date=e.sealed_snapshot_date
    where e.prepared is not true and e.no_snapshot
      and s.puzzle_date=e.puzzle_date and s.puzzle_number=e.puzzle_number and s.ruleset_version='points-v4'
      and e.revision>=s.editorial_revision::bigint+case when e.status='scheduled' then 1 else 2 end
      and isfinite(s.issued_at) and s.issued_at<=p_as_of
      and ((s.issuance_mode='release' and (s.issued_at at time zone 'America/Los_Angeles')::date=e.puzzle_date)
        or (s.issuance_mode='advance' and (s.issued_at at time zone 'America/Los_Angeles')::date<e.puzzle_date))
    union all
    select e.prepared_id,e.puzzle_date,e.puzzle_number
    from editorial e
    where e.prepared and e.status='scheduled' and e.sealed_snapshot_date is null
      and not exists (select from public.original_primary_snapshots s where s.puzzle_date=e.puzzle_date)
      and e.exact_revision and e.prepared_at<=p_as_of
      and ((e.prepared_at at time zone 'America/Los_Angeles')::date<e.puzzle_date
        or (e.puzzle_date=date '2026-12-27' and e.revision=1
          and (e.prepared_at at time zone 'America/Los_Angeles')::date=e.puzzle_date))
  )
  select v.puzzle_id,v.puzzle_date,v.puzzle_number,'points-v4',v.puzzle_date::timestamp at time zone 'America/Los_Angeles'
  from proven v where v.puzzle_id ~ ('^daily-'||v.puzzle_date::text||'-editorial-[0-9a-f]{8}$');
$$;
revoke all on function public.discover_primary_publications_v1(timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.discover_primary_publications_v1(timestamptz) to service_role;

create or replace function private.refresh_discover_lineup_activity_v1()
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
    union all
    -- The signed cohort requires the same eligible receipt as its leaderboard.
    select p.puzzle_id,p.published,count(*)
    from public.daily_completed_results r
    join public.discover_primary_publications_v1(cutoff) p using(puzzle_id,puzzle_date,puzzle_number,ruleset_version)
    join public.primary_daily_signed_policy s on s.singleton
    where r.ruleset_version='points-v4' and r.puzzle_id like 'daily-%-editorial-%'
      and r.created_at>=since and r.created_at<cutoff
      and case when r.puzzle_date>=s.cutover_date then exists (
        select from public.primary_daily_signed_completions c
        where c.submission_id=r.submission_id and c.puzzle_id=r.puzzle_id
          and c.puzzle_date=r.puzzle_date and c.ruleset_version=r.ruleset_version
          and c.eligible and c.purpose='ranked' and c.result_row=(to_jsonb(r)-'created_at')
      ) else r.submission_id not like 'primary-signed-%' end
    group by p.puzzle_id,p.published
  )
  select puzzle_id,plays,row_number() over(order by plays desc,published desc,puzzle_id),cutoff from counts;
end;
$$;
revoke all on function private.refresh_discover_lineup_activity_v1() from public,anon,authenticated,service_role;

-- The server supplies current deployment gates. Revalidate public metadata on
-- every read, then renumber survivors. A 546th item signals overflow to the server.
create function public.discover_lineups_v2(
  p_first_day date,p_last_day date,p_ranked_ids text[],p_current_primary_id text,
  p_include_archive boolean,p_prepared_from date,p_signed_from date
) returns jsonb language sql stable security invoker set search_path='' set timezone='UTC' as $$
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
    union all
    select p.puzzle_id,p.published,
      jsonb_build_object('primary',true,'puzzle_id',p.puzzle_id,'puzzle_date',p.puzzle_date,
        'puzzle_number',p.puzzle_number,'ruleset_version',p.ruleset_version)
    from public.discover_primary_publications_v1(statement_timestamp()) p
    where (p_include_archive or p_current_primary_id is not null) and p.puzzle_date>=p_first_day
      and case when p.puzzle_date=(statement_timestamp() at time zone 'America/Los_Angeles')::date
        then p.puzzle_id=p_current_primary_id else p_include_archive end
  ), hot as materialized (
    select e.item,a.plays,row_number() over(order by a.position) as rank
    from public.discover_lineup_activity a join eligible e using(puzzle_id)
    where a.as_of<=statement_timestamp() and a.as_of>statement_timestamp()-interval '65 minutes'
    order by a.position limit 546
  )
  select case
    when (p_include_archive or p_current_primary_id is not null)
      and (p_prepared_from is distinct from public.original_primary_prepared_cutoff()
        or not exists (select from public.primary_daily_signed_policy s
          where s.singleton and s.cutover_date is not distinct from p_signed_from)) then null
    when (select count(*) from hot)>=2 then
      jsonb_build_object('kind','hot','items',(
        select jsonb_agg(item||jsonb_build_object('plays',plays,'rank',rank) order by rank) from hot))
    else
      jsonb_build_object('kind','recent','items',coalesce((
        select jsonb_agg(item order by published desc,puzzle_id)
        from (select * from eligible order by published desc,puzzle_id limit 546) recent
      ),'[]'::jsonb))
  end;
$$;
revoke all on function public.discover_lineups_v2(date,date,text[],text,boolean,date,date)
  from public,anon,authenticated,service_role;
grant execute on function public.discover_lineups_v2(date,date,text[],text,boolean,date,date) to service_role;
