-- Isolated synthetic fixture only; caller must wrap schema + test in BEGIN/ROLLBACK.
do $test$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); id uuid; sid text;
  d date:=(clock_timestamp() at time zone 'America/Los_Angeles')::date;
  pid text:='daily-'||d::text||'-editorial-'||left(md5(gen_random_uuid()::text),8);
  digest text:=repeat('a',64); ts timestamptz:=clock_timestamp();
  facts jsonb; rows jsonb; result jsonb; response jsonb; saved_id text;
  owner_id uuid; purpose text; i integer; n integer; guest_id text; other_id text; duplicate_id text;
  failed_constraint text; expected_games integer;
  custom_attempt uuid:=gen_random_uuid(); custom_id text; custom_digest text; custom_row record; cursor_row record;
  custom_facts jsonb:='[{"pitchNumber":1,"initials":"P1","outcome":"HR","hintsRevealed":0,"wrongGuesses":0,"resolution":"correct"}]';
  custom_summary jsonb:='{"points":4,"maximumPoints":4,"atBatsCompleted":1,"totalAtBats":1,"completed":true,"strikeouts":0}';
  custom_clues jsonb:='{"schemaVersion":1,"hintLayout":[{"slot":1,"hintType":"main_decade","displayLabel":"Decade"},{"slot":2,"hintType":"teams","displayLabel":"Teams"},{"slot":3,"hintType":"position","displayLabel":"Position"},{"slot":4,"hintType":"stats","displayLabel":"Stats"}],"pitches":[{"pitchNumber":1,"canonicalPlayerId":"fixture-player-1","initials":"P1","hintValues":["2000s","Mets","SS","HR 123"]}]}';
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
      -- Inject a failure at the LAST write, after receipt and nine at-bats.
      -- The inner subtransaction also rolls back the fixture-only constraint.
      begin
        execute format('alter table public.daily_completed_results add constraint fixture_signed_terminal_failure check (submission_id <> %L) not valid',sid);
        perform public.commit_primary_daily_signed_completion(id,ts,digest,a,purpose,result,rows);
        raise exception 'Late completion failure not triggered';
      exception when check_violation then
        get stacked diagnostics failed_constraint = constraint_name;
        if failed_constraint is distinct from 'fixture_signed_terminal_failure' then raise; end if;
      end;
      if exists(select 1 from public.primary_daily_signed_completions where submission_id=sid)
        or exists(select 1 from public.daily_completed_results where submission_id=sid)
        or exists(select 1 from public.daily_at_bat_results where attempt_id=sid)
        or exists(select 1 from public.daily_nine_completed_score_buckets_v2(pid,d,1,'points-v4',null))
      then raise exception 'Late completion failure left an orphaned population'; end if;
      for i in 1..9 loop
        if exists(select 1 from public.daily_nine_at_bat_score_buckets_v2(pid,d,1,'points-v4',i::smallint,null))
        then raise exception 'Late completion failure left a statistical contribution'; end if;
      end loop;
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
    -- Exercise the actual Discover and per-batter comparison bucket readers,
    -- after the exact retry and after each private/eligible admission decision.
    expected_games:=case when n<=2 then 1 when n=3 then 2 else 3 end;
    if (select coalesce(sum(result_count),0) from public.daily_nine_completed_score_buckets_v2(pid,d,1,'points-v4',null))<>expected_games
      or (select count(*) from public.daily_completed_results where puzzle_id=pid and ruleset_version='points-v4')<>expected_games
      or (select count(*) from public.daily_at_bat_results where puzzle_id=pid and ruleset_version='points-v4')<>9*expected_games
      or exists(select 1 from public.daily_at_bat_results ab
        left join public.daily_completed_results done on done.submission_id=ab.attempt_id
          and done.puzzle_id=ab.puzzle_id and done.puzzle_date=ab.puzzle_date
          and done.puzzle_number=ab.puzzle_number and done.ruleset_version=ab.ruleset_version
        where ab.puzzle_id=pid and ab.ruleset_version='points-v4' and done.submission_id is null)
    then raise exception 'Completed game and at-bat population divergence'; end if;
    for i in 1..9 loop
      if (select coalesce(sum(result_count),0) from public.daily_nine_at_bat_score_buckets_v2(pid,d,1,'points-v4',i::smallint,null))<>expected_games
      then raise exception 'Duplicate or missing statistical contribution for slot %',i; end if;
    end loop;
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
  -- Same account, two distinct verified completion authorities; no copied data.
  custom_id:='custom-lineup-v2-'||gen_random_uuid()::text;
  custom_digest:=md5(custom_id)||md5(custom_id||'-browser');
  insert into public.custom_nine_issued_challenges(puzzle_id,schema_version,ruleset_version,canonical_player_ids,clue_snapshot,issued_at,creator_account_id,display_title)
    values(custom_id,2,'points-v4','["fixture-player-1"]',custom_clues,now(),b,'Fixture Custom');
  insert into public.custom_nine_attempt_states(challenge_id,browser_key_digest,attempt_id,revision,current_progression_token,
    terminal_at_bats,status,result_account_bound,result_account_id,result_account_verified_revision)
    values(custom_id,custom_digest,custom_attempt,0,'fixture-start','[]','active',true,a,0);
  update public.custom_nine_attempt_states set revision=1,current_progression_token='fixture-final',
    terminal_at_bats=custom_facts,status='completed',completed_at=now(),result_account_verified_revision=1
    where attempt_id=custom_attempt;
  select * into custom_row from public.admit_custom_lineup_v2_completed_attempt(custom_id,custom_digest,custom_summary,array[4::numeric]);
  if not custom_row.created then raise exception 'Custom admission fixture failed'; end if;
  -- Current profile, not a duplicated permanent game name.
  if has_table_privilege('anon','public.custom_lineup_v2_result_display_projection','SELECT')
    or has_table_privilege('authenticated','public.custom_lineup_v2_result_display_projection','SELECT')
    or has_table_privilege('service_role','public.custom_lineup_v2_result_display_projection','INSERT,UPDATE,DELETE')
    or not exists(select 1 from public.read_custom_lineup_v2_completion_display(custom_id,custom_digest)
      where display_mode='named' and display_name='Edited Alias')
    or public.custom_lineup_v2_competitive_snapshot_v1(custom_id,custom_digest)->>'ownDisplayName' is distinct from 'Edited Alias'
    or exists(select 1 from public.read_custom_lineup_v2_completion_display(custom_id,repeat('f',64)))
  then raise exception 'Custom account profile projection failed'; end if;
  begin
    perform public.record_custom_lineup_v2_completion_display(custom_id,custom_digest,'named','Forbidden');
    raise exception 'Bound Custom result accepted a guest name';
  exception when invalid_parameter_value then null; end;
  update public.account_profiles set show_anonymous=true where account_id=a;
  if not exists(select 1 from public.read_custom_lineup_v2_completion_display(custom_id,custom_digest)
      where display_mode='anonymous' and display_name is null)
    or public.custom_lineup_v2_competitive_snapshot_v1(custom_id,custom_digest)->>'ownDisplayName' is not null
  then raise exception 'Custom anonymous preference failed'; end if;
  update public.account_profiles set show_anonymous=false where account_id=a;
  -- A second, unbound browser can choose its own guest name; active peers
  -- must show the current account alias, without changing the population.
  insert into public.custom_nine_attempt_states(challenge_id,browser_key_digest,attempt_id,revision,current_progression_token,
    terminal_at_bats,status)
    values(custom_id,repeat('f',64),gen_random_uuid(),0,'fixture-guest','[]','active');
  if public.custom_lineup_v2_active_comparison_v1(custom_id,repeat('f',64))->'leaderboard'->0->>'displayName' is distinct from 'Edited Alias'
  then raise exception 'Custom active peer profile projection failed'; end if;
  update public.custom_nine_attempt_states set revision=1,current_progression_token='fixture-guest-final',
    terminal_at_bats=custom_facts,status='completed',completed_at=now()
    where challenge_id=custom_id and browser_key_digest=repeat('f',64);
  select * into custom_row from public.admit_custom_lineup_v2_completed_attempt(custom_id,repeat('f',64),custom_summary,array[4::numeric]);
  if not custom_row.created or exists(select 1 from public.read_custom_lineup_v2_completion_display(custom_id,repeat('f',64)))
  then raise exception 'Custom guest naming initial state failed'; end if;
  perform public.record_custom_lineup_v2_completion_display(custom_id,repeat('f',64),'named','Guest Custom');
  if not exists(select 1 from public.read_custom_lineup_v2_completion_display(custom_id,repeat('f',64))
      where display_mode='named' and display_name='Guest Custom')
    or (public.custom_lineup_v2_competitive_snapshot_v1(custom_id,custom_digest)->>'eligibleCount')::int<>2
  then raise exception 'Custom guest parity failed'; end if;
  if has_function_privilege('anon','public.read_account_game_results_v1(uuid,timestamptz,text,text,text)','EXECUTE')
    or has_function_privilege('authenticated','public.read_account_game_results_v1(uuid,timestamptz,text,text,text)','EXECUTE')
    or not has_function_privilege('service_role','public.read_account_game_results_v1(uuid,timestamptz,text,text,text)','EXECUTE')
    or (select count(*) from public.read_account_game_results_v1(a))<>4
    or (select count(*) from public.read_account_game_results_v1(b))<>1
    or exists(select 1 from public.read_account_game_results_v1(null))
    or not exists(select 1 from public.read_account_game_results_v1(a)
      where result_source='custom_v2' and lineup_id=custom_id and result_id=custom_attempt::text
        and lineup_date is null and points=4 and maximum_points=4 and lineup_length=1
        and lineup_title='Fixture Custom' and lineup_number is null and terminal_facts=custom_facts)
    or not exists(select 1 from public.read_account_game_results_v1(a)
      where result_id=saved_id and lineup_title='Daily Nine' and lineup_number=1
        and jsonb_array_length(terminal_facts)=9)
    or exists(select 1 from public.read_account_game_results_v1(a) where history_games<>4
      or history_points<>4 or history_maximum_points<>112 or history_at_bats<>28 or history_strikeouts<>27)
    or (select count(*) from public.read_account_game_results_v1(a) where not population_admitted)<>2
    or exists(select 1 from public.read_account_game_results_v1(a) where result_id in (guest_id,other_id))
    or exists(select 1 from public.read_account_game_results_v1(b) where result_id in (saved_id,custom_attempt::text))
  then raise exception 'Universal account history or privacy mismatch'; end if;
  -- Exact account readback uses the same eligible cohort without returning the browser digest.
  if has_function_privilege('anon','public.read_account_custom_completed_snapshot_v1(uuid,text,text)','EXECUTE')
    or has_function_privilege('authenticated','public.read_account_custom_completed_snapshot_v1(uuid,text,text)','EXECUTE')
    or not has_function_privilege('service_role','public.read_account_custom_completed_snapshot_v1(uuid,text,text)','EXECUTE')
    or public.read_account_custom_completed_snapshot_v1(a,custom_id,custom_attempt::text)
       is distinct from public.custom_lineup_v2_competitive_snapshot_v1(custom_id,custom_digest)
    or public.read_account_custom_completed_snapshot_v1(b,custom_id,custom_attempt::text) is not null
    or public.read_account_custom_completed_snapshot_v1(null,custom_id,custom_attempt::text) is not null
    or public.read_account_custom_completed_snapshot_v1(a,'wrong',custom_attempt::text) is not null
  then raise exception 'Custom exact account snapshot isolation failed'; end if;
  -- Exact open chooses the admitted winner, never a later duplicate/practice.
  if (select count(*) from public.read_account_game_results_v1(a,null,null,null,pid))<>1
    or not exists(select 1 from public.read_account_game_results_v1(a,null,null,null,pid)
      where result_id=saved_id and history_games=3)
    or not exists(select 1 from public.read_account_game_results_v1(a,null,null,null,custom_id)
      where result_id=custom_attempt::text and history_games=1)
    or exists(select 1 from public.read_account_game_results_v1(b,null,null,null,custom_id))
    or exists(select 1 from public.read_account_game_results_v1(a,null,null,null,'missing'))
    or exists(select 1 from public.read_account_game_results_v1(a,ts,'primary_signed',saved_id,pid))
  then raise exception 'Exact lineup ownership lookup failed'; end if;
  select * into cursor_row from public.read_account_game_results_v1(a) limit 1;
  if (select count(*) from public.read_account_game_results_v1(a,cursor_row.recorded_at,cursor_row.result_source,cursor_row.result_id))<>3
    or exists(select 1 from public.read_account_game_results_v1(a,cursor_row.recorded_at,cursor_row.result_source,cursor_row.result_id)
      where result_id=cursor_row.result_id or history_games<>4 or history_maximum_points<>112)
    or exists(select 1 from public.read_account_game_results_v1(a,cursor_row.recorded_at,null,null))
  then raise exception 'Universal history cursor mismatch'; end if;
  -- Second completed browser for the same verified owner: save personal facts,
  -- never add another ranked result or comparison observation.
  insert into public.custom_nine_attempt_states(challenge_id,browser_key_digest,attempt_id,revision,current_progression_token,
    terminal_at_bats,status,result_account_bound,result_account_id,result_account_verified_revision)
    values(custom_id,repeat('e',64),gen_random_uuid(),0,'fixture-second','[]','active',true,a,0);
  update public.custom_nine_attempt_states set revision=1,current_progression_token='fixture-second-final',
    terminal_at_bats=custom_facts,status='completed',completed_at=now(),result_account_verified_revision=1
    where challenge_id=custom_id and browser_key_digest=repeat('e',64);
  select * into custom_row from public.admit_custom_lineup_v2_completed_attempt(custom_id,repeat('e',64),custom_summary,array[4::numeric]);
  if not custom_row.created
    or (select count(*) from public.custom_account_competition_admissions where challenge_id=custom_id and admitted)<>1
    or (select count(*) from public.custom_account_competition_admissions where challenge_id=custom_id and not admitted)<>1
    or (select count(*) from public.custom_lineup_v2_eligible_scores_v1(custom_id))<>2
    or (select count(*) from public.read_account_game_results_v1(a))<>5
    or not exists(select 1 from public.read_account_game_results_v1(a)
      where result_id=custom_row.submission_id and not population_admitted and points=4)
    or not exists(select 1 from public.read_account_game_results_v1(a,null,null,null,custom_id)
      where result_id=custom_attempt::text and population_admitted)
    or has_table_privilege('anon','public.custom_account_competition_admissions','SELECT')
    or has_table_privilege('authenticated','public.custom_account_competition_admissions','INSERT')
  then raise exception 'Custom duplicate private admission mismatch'; end if;
  if public.read_account_custom_completed_snapshot_v1(a,custom_id,custom_row.submission_id) is not null
  then raise exception 'Private duplicate leaked account snapshot'; end if;
  select * into custom_row from public.admit_custom_lineup_v2_completed_attempt(custom_id,repeat('e',64),custom_summary,array[4::numeric]);
  if custom_row.created then raise exception 'Custom duplicate retry not idempotent'; end if;
  -- Complete a second verified attempt but do not submit until deletion wins.
  insert into public.custom_nine_attempt_states(challenge_id,browser_key_digest,attempt_id,revision,current_progression_token,
    terminal_at_bats,status,result_account_bound,result_account_id,result_account_verified_revision)
    values(custom_id,repeat('d',64),gen_random_uuid(),0,'fixture-deletion-start','[]','active',true,a,0)
    returning attempt_id into id;
  update public.custom_nine_attempt_states set revision=1,current_progression_token='fixture-deletion-final',
    terminal_at_bats=custom_facts,status='completed',completed_at=now(),result_account_verified_revision=1
    where attempt_id=id;
  delete from auth.users u where u.id=a;
  begin
    perform public.admit_custom_lineup_v2_completed_attempt(custom_id,repeat('d',64),custom_summary,array[4::numeric]);
    raise exception 'Deleted duplicate became a guest completion';
  exception when check_violation then
    if sqlerrm <> 'Custom completion account provenance is unavailable.' then raise; end if;
  end;
  if exists(select 1 from public.custom_nine_completed_results where submission_id=id::text)
    or exists(select 1 from public.custom_nine_at_bat_results where attempt_id=id::text)
    or exists(select 1 from public.custom_result_account_links where submission_id=id::text)
    or exists(select 1 from public.custom_account_competition_admissions where submission_id=id::text)
  then raise exception 'Tombstoned submission left partial population'; end if;
  -- The already-admitted original remains an exact idempotent SQL retry.
  select * into custom_row from public.admit_custom_lineup_v2_completed_attempt(custom_id,custom_digest,custom_summary,array[4::numeric]);
  if custom_row.created then raise exception 'Deleted owner existing retry duplicated score'; end if;
  if not exists(select 1 from public.read_custom_lineup_v2_completion_display(custom_id,custom_digest)
      where display_mode='anonymous' and display_name is null)
    or (public.custom_lineup_v2_competitive_snapshot_v1(custom_id,custom_digest)->>'eligibleCount')::int<>2
  then raise exception 'Deleted Custom owner projection failed'; end if;
  if exists(select 1 from public.read_account_game_results_v1(a))
    or (select count(*) from public.read_account_game_results_v1(b))<>1
    or not exists(select 1 from public.custom_nine_completed_results where submission_id=custom_attempt::text)
  then raise exception 'Universal history deletion mismatch'; end if;
  if public.read_account_custom_completed_snapshot_v1(a,custom_id,custom_attempt::text) is not null
  then raise exception 'Deleted account snapshot remained accessible'; end if;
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
