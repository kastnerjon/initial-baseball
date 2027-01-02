-- Isolated QA only, after the v2 migration. Requires released prepared days
-- before and after the signed cutoff. No editorial writes. Always roll back.
begin;
set local lock_timeout='500ms';
set local statement_timeout='15s';
set local timezone='UTC';

do $permissions$
declare
  f regprocedure; r text;
begin
  foreach f in array array[
    'public.discover_primary_publications_v1(timestamptz)'::regprocedure,
    'public.discover_lineups_v2(date,date,text[],text,boolean,date,date)'::regprocedure
  ] loop
    if (select prosecdef or provolatile<>'s' from pg_proc where oid=f) then raise exception 'RPC settings'; end if;
    foreach r in array array['anon','authenticated','service_role'] loop
      if has_function_privilege(r,f,'execute')<>(r='service_role') then raise exception 'RPC grants'; end if;
    end loop;
  end loop;
  if exists(select from public.discover_primary_publications_v1(statement_timestamp()+interval '1 day'))
    then raise exception 'Future projection'; end if;
end $permissions$;

-- Use published metadata only. Generate new, unrelated synthetic completions
-- and assert deltas so pre-existing QA traffic cannot make the test pass.
select private.refresh_discover_lineup_activity_v1();
create temp table chosen on commit drop as
  select distinct on (signed) p.*,p.puzzle_date>=s.cutover_date as signed,coalesce(a.plays,0) as baseline
  from public.discover_primary_publications_v1(statement_timestamp()) p
  cross join public.primary_daily_signed_policy s
  left join public.discover_lineup_activity a using(puzzle_id)
  where p.puzzle_date>=public.original_primary_prepared_cutoff()
    and p.puzzle_date<(now() at time zone 'America/Los_Angeles')::date
  order by signed,p.puzzle_date desc;
grant select on chosen to service_role;
do $fixtures$
declare
  p record; t int; attempt uuid; sid text; facts jsonb; rows jsonb; result jsonb; response jsonb;
  digest text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
  cutoff timestamptz:=date_trunc('hour',statement_timestamp());
begin
  if (select count(*) from chosen)<>2 then raise exception 'Missing released pre/post signed fixtures'; end if;
  for p in select * from chosen loop
    for t in 1..3 loop
      attempt:=gen_random_uuid();
      sid:='primary-signed-'||attempt::text;
      select jsonb_agg(jsonb_build_object('pitchNumber',i,'initials','QA','outcome','K',
        'hintsRevealed',0,'wrongGuesses',0,'resolution','give_up') order by i),
        jsonb_agg(jsonb_build_object('attempt_id',sid,'schema_version',1,'puzzle_id',p.puzzle_id,
          'puzzle_date',p.puzzle_date,'puzzle_number',p.puzzle_number,'ruleset_version','points-v4',
          'pitch_number',i,'initials','QA','outcome','K','hints_revealed',0,'wrong_guesses',0,
          'resolution','give_up','awarded_points',0) order by i)
        into facts,rows from generate_series(1,9) i;
      result:=jsonb_build_object('submission_id',sid,'schema_version',1,'puzzle_id',p.puzzle_id,
        'puzzle_date',p.puzzle_date,'puzzle_number',p.puzzle_number,'ruleset_version','points-v4',
        'completed_at_bats',facts,'summary',jsonb_build_object('points',0,'maximumPoints',36,
          'atBatsCompleted',9,'totalAtBats',9,'completed',true,'strikeouts',9));
      if p.signed then
        response:=public.commit_primary_daily_signed_completion(attempt,now()-interval '2 hours',
          digest,null,case when t=3 then 'practice' else 'ranked' end,result,rows);
        if response is distinct from jsonb_build_object('status','created','eligible',t=1)
          then raise exception 'Unexpected signed eligibility'; end if;
        update public.daily_completed_results set created_at=cutoff-interval '1 hour' where submission_id=sid;
      else
        -- Two exact legacy finishes plus a cross-number decoy.
        insert into public.daily_completed_results(submission_id,schema_version,puzzle_id,puzzle_date,
          puzzle_number,ruleset_version,completed_at_bats,summary,created_at)
          values(attempt::text,1,p.puzzle_id,p.puzzle_date,p.puzzle_number+(t=3)::int,
            'points-v4',facts,result->'summary',cutoff-interval '24 hours');
      end if;
    end loop;
  end loop;
end $fixtures$;

select private.refresh_discover_lineup_activity_v1();
delete from public.discover_lineup_activity a where not exists(select from chosen c where c.puzzle_id=a.puzzle_id);
set local role service_role;
do $read$
declare
  d date:=(now() at time zone 'America/Los_Angeles')::date;
  prepared date:=public.original_primary_prepared_cutoff();
  signed_day date:=(select cutover_date from public.primary_daily_signed_policy where singleton);
  a jsonb;
begin
  if exists(select from chosen c left join public.discover_lineup_activity r using(puzzle_id)
    where r.plays is distinct from c.baseline+case when c.signed then 1 else 2 end)
    then raise exception 'Primary eligibility, window or identity'; end if;
  a:=public.discover_lineups_v2(prepared,d,'{}',null,true,prepared,signed_day);
  if a->>'kind' is distinct from 'hot' or jsonb_array_length(a->'items') is distinct from 2
    or a#>>'{items,0,rank}' is distinct from '1' or a#>>'{items,1,rank}' is distinct from '2'
    or exists(select from jsonb_array_elements(a->'items') i
        left join chosen c on c.puzzle_id=i->>'puzzle_id'
        where c.puzzle_id is null or i->>'primary' is distinct from 'true'
          or (i->>'puzzle_number')::integer is distinct from c.puzzle_number
          or (i->>'puzzle_date')::date is distinct from c.puzzle_date)
    or a::text~'snapshot|canonical|submission|summary|account|creator|clue|bats|player'
    then raise exception 'Primary rank, projection or admission'; end if;
  if public.discover_lineups_v2(prepared,d,null,null,true,prepared+1,signed_day) is not null
    or public.discover_lineups_v2(prepared,d,null,null,true,prepared,signed_day+1) is not null
    then raise exception 'Policy mismatch'; end if;
  a:=public.discover_lineups_v2(prepared,d,'{}',null,false,prepared,signed_day);
  if a->>'kind' is distinct from 'recent' or a::text~'"(plays|rank|primary)"'
    then raise exception 'Archive gate'; end if;
  a:=public.discover_lineups_v2(signed_day,d,'{}',null,true,prepared,signed_day);
  if a->>'kind' is distinct from 'recent' or a::text~'"(plays|rank)"'
    then raise exception 'One eligible row'; end if;
end $read$;
reset role;
update public.discover_lineup_activity set as_of=statement_timestamp()-interval '65 minutes';
set local role service_role;
do $stale$
declare a jsonb;
begin
  a:=public.discover_lineups_v2(date '2026-12-06',current_date,null,null,true,
    public.original_primary_prepared_cutoff(),(select cutover_date from public.primary_daily_signed_policy where singleton));
  if a->>'kind' is distinct from 'recent' or a::text~'"(plays|rank)"'
    or exists(select from jsonb_array_elements(a->'items') i
      where i->>'primary'='true' and (i->>'puzzle_date')::date>=(now() at time zone 'America/Los_Angeles')::date)
    then raise exception 'Stale fallback or unverified current primary'; end if;
end $stale$;
rollback;
