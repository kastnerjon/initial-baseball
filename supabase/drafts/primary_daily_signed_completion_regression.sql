-- Isolated synthetic fixture only; caller must wrap schema + test in BEGIN/ROLLBACK.
do $test$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); id uuid; sid text;
  d date:=(clock_timestamp() at time zone 'America/Los_Angeles')::date;
  pid text:='daily-'||d::text||'-editorial-'||left(md5(gen_random_uuid()::text),8);
  digest text:=repeat('a',64); ts timestamptz:=clock_timestamp();
  facts jsonb; rows jsonb; result jsonb; response jsonb; saved_id text;
  owner_id uuid; purpose text; i integer; n integer; guest_id text; other_id text; duplicate_id text;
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
    if n=2 then duplicate_id:=sid; end if;
    if n=3 then other_id:=sid; end if;
    if n=4 then guest_id:=sid; end if;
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
  -- Signed winner projection is independent of the legacy UUID/name path.
  if has_function_privilege('anon','public.daily_nine_primary_signed_leaderboard(text,date,integer,text,uuid,text,date)','EXECUTE')
    or has_function_privilege('authenticated','public.name_primary_daily_signed_guest(text,text,text)','EXECUTE')
    or has_table_privilege('service_role','public.primary_daily_signed_guest_names','INSERT,UPDATE,DELETE')
  then raise exception 'Signed projection privilege failure'; end if;
  insert into public.account_profiles(account_id,display_alias,show_anonymous) values(a,'First Player',false),(b,'Hidden Alias',true);
  if (select count(*) from public.daily_nine_primary_signed_leaderboard(pid,d,1,'points-v4',a,null,d))<>3
    or not exists(select 1 from public.daily_nine_primary_signed_leaderboard(pid,d,1,'points-v4',a,null,d)
      where is_own_entry and display_name='First Player' and has_stored_name and total_entries=3)
    or exists(select 1 from public.daily_nine_primary_signed_leaderboard(pid,d,1,'points-v4',null,repeat('b',64),d) where is_own_entry)
    or exists(select 1 from public.daily_nine_primary_signed_leaderboard(pid,d,1,'points-v4',a,null,d) where display_name='Hidden Alias')
    or exists(select 1 from public.daily_nine_primary_signed_leaderboard(pid,d,1,'points-v4',a,null,d+1))
    or exists(select 1 from public.daily_nine_primary_signed_leaderboard(pid,d,2,'points-v4',a,null,d))
  then raise exception 'Signed leaderboard admission or own scope mismatch'; end if;
  if public.name_primary_daily_signed_guest(saved_id,digest,'Forbidden')<>'not_eligible'
    or public.name_primary_daily_signed_guest(duplicate_id,digest,'Forbidden')<>'not_eligible'
    or public.name_primary_daily_signed_guest(guest_id,repeat('b',64),'Forbidden')<>'not_eligible'
    or public.name_primary_daily_signed_guest(guest_id,digest,'Guest Player')<>'created'
    or public.name_primary_daily_signed_guest(guest_id,digest,'Guest Player')<>'existing'
    or public.name_primary_daily_signed_guest(guest_id,digest,'Other')<>'conflict'
  then raise exception 'Signed guest naming boundary failed'; end if;
  if not exists(select 1 from public.daily_nine_primary_signed_leaderboard(pid,d,1,'points-v4',null,digest,d)
    where is_own_entry and display_name='Guest Player' and has_stored_name)
  then raise exception 'Signed guest rank missing'; end if;
  begin
    insert into public.daily_nine_leaderboard_entries(submission_id,display_name) values(saved_id,'Forbidden');
    raise exception 'Legacy name bypass';
  exception when check_violation then null; end;
  update public.account_profiles set display_alias='Edited Alias' where account_id=a;
  if not exists(select 1 from public.daily_nine_primary_signed_leaderboard(pid,d,1,'points-v4',a,null,d)
    where is_own_entry and display_name='Edited Alias')
  then raise exception 'Alias not projected dynamically'; end if;
  delete from auth.users u where u.id=a;
  if exists(select 1 from public.daily_nine_primary_signed_leaderboard(pid,d,1,'points-v4',a,null,d)
    where is_own_entry or display_name='Edited Alias')
    or public.name_primary_daily_signed_guest(saved_id,digest,'Forbidden')<>'not_eligible'
    or (select count(*) from public.daily_nine_primary_signed_leaderboard(pid,d,1,'points-v4',null,null,d))<>3
  then raise exception 'Deletion changed rank or leaked alias'; end if;
  if not exists(select 1 from public.primary_daily_signed_completions where submission_id=saved_id and account_bound and account_id is null and eligible)
    or not exists(select 1 from public.daily_completed_results where submission_id=saved_id)
    then raise exception 'Deletion lost score or tombstone'; end if;
end
$test$;
