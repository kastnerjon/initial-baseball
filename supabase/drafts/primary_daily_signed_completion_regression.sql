-- Isolated synthetic fixture only; caller must wrap schema + test in BEGIN/ROLLBACK.
do $test$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); id uuid; sid text;
  d date:=(clock_timestamp() at time zone 'America/Los_Angeles')::date;
  pid text:='daily-'||d::text||'-editorial-'||left(md5(gen_random_uuid()::text),8);
  digest text:=repeat('a',64); ts timestamptz:=clock_timestamp();
  facts jsonb; rows jsonb; result jsonb; response jsonb; saved_id text;
  owner_id uuid; purpose text; i integer; n integer;
begin
  if not (select relrowsecurity from pg_class where oid='public.primary_daily_signed_completions'::regclass)
    or has_table_privilege('anon','public.primary_daily_signed_completions','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','public.primary_daily_signed_completions','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('service_role','public.primary_daily_signed_completions','INSERT,UPDATE,DELETE')
    or has_function_privilege('anon','public.commit_primary_daily_signed_completion(uuid,timestamptz,text,uuid,text,jsonb,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.commit_primary_daily_signed_completion(uuid,timestamptz,text,uuid,text,jsonb,jsonb)','EXECUTE')
    or not has_function_privilege('service_role','public.commit_primary_daily_signed_completion(uuid,timestamptz,text,uuid,text,jsonb,jsonb)','EXECUTE')
  then raise exception 'Private completion grants failed'; end if;
  insert into auth.users(id) values(a),(b);
  -- Test-only activation; the actual prospective policy requires separately approved migration.
  update public.primary_daily_signed_policy set cutover_date=d where singleton;
  for n in 1..6 loop
    id:=gen_random_uuid(); sid:='primary-signed-'||id::text;
    owner_id:=case when n in (1,2,6) then a when n=3 then b else null end;
    purpose:=case when n=6 then 'practice' else 'ranked' end;
    facts:='[]'; rows:='[]';
    for i in 1..9 loop
      facts:=facts||jsonb_build_array(jsonb_build_object('pitchNumber',i,'initials','HP','outcome','K',
        'hintsRevealed',0,'wrongGuesses',0,'resolution','give_up'));
      rows:=rows||jsonb_build_array(jsonb_build_object('attempt_id',sid,'schema_version',1,'puzzle_id',pid,'puzzle_date',d::text,
        'puzzle_number',1,'ruleset_version','points-v4','pitch_number',i,'initials','HP','outcome','K','hints_revealed',0,
        'wrong_guesses',0,'resolution','give_up','awarded_points',0));
    end loop;
    result:=jsonb_build_object('submission_id',sid,'schema_version',1,'puzzle_id',pid,'puzzle_date',d::text,'puzzle_number',1,
      'ruleset_version','points-v4','completed_at_bats',facts,'summary',jsonb_build_object('points',0,'maximumPoints',36,
      'atBatsCompleted',9,'totalAtBats',9,'completed',true,'strikeouts',9));
    if n=1 then
      begin
        perform public.commit_primary_daily_signed_completion(id,ts,digest,a,purpose,jsonb_set(result,'{summary,points}','1'),rows);
        raise exception 'Incorrect summary accepted';
      exception when invalid_parameter_value then null; end;
      if exists(select 1 from public.primary_daily_signed_completions where submission_id=sid) then raise exception 'Partial receipt'; end if;
    end if;
    response:=public.commit_primary_daily_signed_completion(id,ts,digest,owner_id,purpose,result,rows);
    if response is distinct from jsonb_build_object('status','created','eligible',n in (1,3,4))
      then raise exception 'Unexpected ranking admission %',n; end if;
    if public.commit_primary_daily_signed_completion(id,ts,digest,owner_id,purpose,result,rows)
      is distinct from jsonb_build_object('status','existing','eligible',n in (1,3,4))
      then raise exception 'Retry changed admission'; end if;
    if (select count(*) from public.daily_completed_results where submission_id=sid)<>(case when n in (1,3,4) then 1 else 0 end)
      or (select count(*) from public.daily_at_bat_results where attempt_id=sid)<>(case when n in (1,3,4) then 9 else 0 end)
      then raise exception 'Competitive population mismatch'; end if;
    if n=1 then saved_id:=sid; end if;
    if n=4 then
      begin
        perform public.commit_primary_daily_signed_completion(id,ts,digest,b,purpose,result,rows);
        raise exception 'Guest claimed on retry';
      exception when invalid_parameter_value then null; end;
    end if;
  end loop;
  -- Legacy random IDs, not merely reserved prefixes, must be denied.
  begin
    insert into public.daily_completed_results(submission_id,schema_version,puzzle_id,puzzle_date,puzzle_number,
      ruleset_version,completed_at_bats,summary)
    values(gen_random_uuid()::text,1,pid,d,1,'points-v4',facts,result->'summary');
    raise exception 'Legacy completion bypass';
  exception when check_violation then null; end;
  begin
    insert into public.daily_at_bat_results(attempt_id,schema_version,puzzle_id,puzzle_date,puzzle_number,ruleset_version,
      pitch_number,initials,outcome,hints_revealed,wrong_guesses,resolution,awarded_points)
    values(gen_random_uuid()::text,1,pid,d,1,'points-v4',1,'HP','K',0,0,'give_up',0);
    raise exception 'Legacy at-bat bypass';
  exception when check_violation then null; end;
  delete from auth.users u where u.id=a;
  if not exists(select 1 from public.primary_daily_signed_completions where submission_id=saved_id and account_bound and account_id is null and eligible)
    or not exists(select 1 from public.daily_completed_results where submission_id=saved_id)
    then raise exception 'Deletion lost score or tombstone'; end if;
end
$test$;
