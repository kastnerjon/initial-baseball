-- Isolated QA only; synthetic rows roll back.
begin;
do $check$
begin
  if has_function_privilege('anon','public.daily_nine_leaderboard_v2(text,date,integer,text,text,date)','execute')
    or has_function_privilege('authenticated','public.daily_nine_leaderboard_v2(text,date,integer,text,text,date)','execute')
    or not has_function_privilege('service_role','public.daily_nine_leaderboard_v2(text,date,integer,text,text,date)','execute')
  then raise exception 'Unexpected leaderboard grants'; end if;
end $check$;
set local role service_role;
do $test$
declare
  d date := (now() at time zone 'America/Los_Angeles')::date;
  p text := 'daily-'||d::text||'-editorial-'||left(gen_random_uuid()::text,8);
  sibling text := 'daily-'||d::text||'-editorial-'||left(gen_random_uuid()::text,8);
  id text; own_id text; pending_id text;
  facts jsonb; i integer; rows jsonb; v_score numeric;
begin
  select jsonb_agg(jsonb_build_object('pitchNumber',s,'initials','AB','outcome','K',
    'hintsRevealed',4,'wrongGuesses',3,'resolution','strikeout') order by s)
    into facts from generate_series(1,9) s;
  for i in 1..13 loop
    id:=gen_random_uuid()::text;
    if i=12 then own_id:=id; end if;
    if i=13 then pending_id:=id; end if;
    v_score:=case when i=12 then 0 else 4.5 end;
    insert into public.daily_completed_results
      (submission_id,schema_version,puzzle_id,puzzle_date,puzzle_number,ruleset_version,completed_at_bats,summary)
      values(id,1,p,d,12345,'points-v4',facts,jsonb_build_object('points',v_score));
    insert into public.daily_at_bat_results
      (attempt_id,schema_version,puzzle_id,puzzle_date,puzzle_number,ruleset_version,pitch_number,initials,outcome,hints_revealed,wrong_guesses,resolution,awarded_points)
      select id,1,p,d,12345,'points-v4',s,'AB','K',4,3,'strikeout',v_score/9
      from generate_series(1,case when i=13 then 8 else 9 end) s;
    if i=1 then insert into public.daily_nine_leaderboard_entries(submission_id,display_name) values(id,'Anonymous'); end if;
  end loop;
  if (select count(*) from public.daily_nine_leaderboard_v2(p,d,12345,'points-v4',own_id,d))<>11
     or (select total_entries from public.daily_nine_leaderboard_v2(p,d,12345,'points-v4',own_id,d) limit 1)<>12
     or not exists(select 1 from public.daily_nine_leaderboard_v2(p,d,12345,'points-v4',own_id,d) where is_own_entry and rank_number=12 and not has_stored_name)
     or not exists(select 1 from public.daily_nine_leaderboard_v2(p,d,12345,'points-v4',null,d) where display_name='Anonymous' and not has_stored_name)
     or (select count(*) from public.daily_nine_leaderboard_v1(p,d,12345,'points-v4',null))<>1
     or exists(select 1 from public.daily_nine_leaderboard_v2(sibling,d,12345,'points-v4',own_id,d))
     or exists(select 1 from public.daily_nine_leaderboard_v2(p,d,12345,'points-v4',own_id,d+1))
  then raise exception 'Automatic ranking or isolation failed'; end if;
  insert into public.daily_at_bat_results
    (attempt_id,schema_version,puzzle_id,puzzle_date,puzzle_number,ruleset_version,pitch_number,initials,outcome,hints_revealed,wrong_guesses,resolution,awarded_points)
    values(pending_id,1,p,d,12345,'points-v4',9,'AB','K',4,3,'strikeout',0.5);
  if not exists(select 1 from public.daily_nine_leaderboard_v2(p,d,12345,'points-v4',pending_id,d) where is_own_entry and total_entries=13 and rank_number=1)
  then raise exception 'Delayed last at-bat did not converge'; end if;
  insert into public.daily_nine_leaderboard_entries(submission_id,display_name) values(own_id,'Anonymous');
  if not exists(select 1 from public.daily_nine_leaderboard_v2(p,d,12345,'points-v4',own_id,d) where is_own_entry and has_stored_name and display_name='Anonymous')
  then raise exception 'Saved literal Anonymous indistinguishable'; end if;
end $test$;

-- Negative primary cases: a complete-looking score is not sufficient.
-- Each case has nine observations; exactly one proof condition is violated.
do $negative$
declare
  d date := (now() at time zone 'America/Los_Angeles')::date;
  p text := 'daily-'||d::text||'-editorial-'||left(gen_random_uuid()::text,8);
  sibling text := 'daily-'||d::text||'-editorial-'||left(gen_random_uuid()::text,8);
  practice text := 'archive-beta-v1-daily-'||right(gen_random_uuid()::text,12);
  id text;
  journal_id text;
  result_puzzle text;
  scenario text;
  facts jsonb;
begin
  select jsonb_agg(jsonb_build_object('pitchNumber',s,'initials','AB','outcome','K',
    'hintsRevealed',4,'wrongGuesses',3,'resolution','strikeout') order by s)
    into facts from generate_series(1,9) s;
  foreach scenario in array array['compatibility','fixture','fact','score','date','number',
      'sibling','ruleset','early_receipt','slot_order','practice'] loop
    id := case when scenario='fixture' then 'qa-fixture-'||gen_random_uuid()::text else gen_random_uuid()::text end;
    journal_id := case when scenario='compatibility' then gen_random_uuid()::text else id end;
    result_puzzle := case when scenario='practice' then practice else p end;
    insert into public.daily_completed_results
      (submission_id,schema_version,puzzle_id,puzzle_date,puzzle_number,ruleset_version,completed_at_bats,summary)
      values(id,1,result_puzzle,d,12345,'points-v4',
        case when scenario='slot_order' then jsonb_set(facts,'{8,pitchNumber}','8'::jsonb) else facts end,
        jsonb_build_object('points',case when scenario='score' then 0.5 else 0 end));
    insert into public.daily_at_bat_results
      (attempt_id,schema_version,puzzle_id,puzzle_date,puzzle_number,ruleset_version,pitch_number,initials,outcome,
       hints_revealed,wrong_guesses,resolution,awarded_points,created_at)
      select journal_id,1,case when scenario='sibling' then sibling else result_puzzle end,
        case when scenario='date' then d-1 else d end,
        case when scenario='number' then 12346 else 12345 end,
        case when scenario='ruleset' then 'points-v3' else 'points-v4' end,
        s,'AB','K',case when scenario='fact' and s=9 then 3 else 4 end,3,'strikeout',0,
        case when scenario='early_receipt' then (d::timestamp at time zone 'America/Los_Angeles') - interval '1 second' else now() end
      from generate_series(1,9) s;
    if exists(select 1 from public.daily_nine_leaderboard_v2(result_puzzle,d,12345,'points-v4',id,d))
    then raise exception 'Ineligible primary case admitted: %',scenario; end if;
  end loop;
end $negative$;

-- Same-roster named editions preserve ranked archive first starts, but not
-- legacy-practice siblings, even when an old completion exists.
do $official$
declare
  d date := (now() at time zone 'America/Los_Angeles')::date - 1;
  ranked_id text := 'daily-ed-v1-'||gen_random_uuid()::text;
  practice_id text := 'daily-ed-v1-'||gen_random_uuid()::text;
  sibling_id text := 'daily-ed-v1-'||gen_random_uuid()::text;
  attempt uuid;
  result_id text;
  ranked_result text;
  facts jsonb;
  snapshot jsonb := '{"schemaVersion":1,"hintLayout":[1,2,3,4],"pitches":[1,2,3,4,5,6,7,8,9]}'::jsonb;
  p text;
begin
  select jsonb_agg(jsonb_build_object('pitchNumber',s,'initials','AB','outcome','K',
    'hintsRevealed',4,'wrongGuesses',3,'resolution','strikeout') order by s)
    into facts from generate_series(1,9) s;
  insert into public.official_daily_publications
    (puzzle_id,puzzle_date,puzzle_number,edition_key,edition_number,title,schema_version,ruleset_version,clue_snapshot,competition_mode)
    values
    (ranked_id,d,12345,'qa-auto-'||right(ranked_id,12),180001,'QA auto ranked',1,'points-v4',snapshot,'ranked'),
    (practice_id,d,12345,'qa-auto-'||right(practice_id,12),180002,'QA auto practice',1,'points-v4',snapshot,'legacy-practice'),
    (sibling_id,d,12345,'qa-auto-'||right(sibling_id,12),180003,'QA auto sibling',1,'points-v4',snapshot,'ranked');
  foreach p in array array[ranked_id,practice_id] loop
    attempt:=gen_random_uuid();
    result_id:='official-'||p||'-'||attempt::text;
    insert into public.official_daily_attempt_states
      (puzzle_id,browser_key_digest,attempt_id,revision,current_progression_token,terminal_at_bats,status,started_at,updated_at,completed_at)
      values(p,repeat('a',64),attempt,9,'qa-token',facts,'completed',now(),now(),now());
    insert into public.daily_completed_results
      (submission_id,schema_version,puzzle_id,puzzle_date,puzzle_number,ruleset_version,completed_at_bats,summary)
      values(result_id,1,p,d,12345,'points-v4',facts,jsonb_build_object('points',4.5));
    if p=ranked_id then ranked_result:=result_id; end if;
  end loop;
  -- A result with no server-owned completion cannot inherit its sibling's rank.
  result_id:='official-'||ranked_id||'-'||gen_random_uuid()::text;
  insert into public.daily_completed_results
    (submission_id,schema_version,puzzle_id,puzzle_date,puzzle_number,ruleset_version,completed_at_bats,summary)
    values(result_id,1,ranked_id,d,12345,'points-v4',facts,jsonb_build_object('points',4.5));
  if exists(select 1 from public.daily_nine_leaderboard_v2(ranked_id,d,12345,'points-v4',result_id,d) where is_own_entry)
  then raise exception 'Unbound signed result admitted'; end if;

  -- A completed state with different terminal facts must not authorize ranking.
  attempt:=gen_random_uuid();
  result_id:='official-'||ranked_id||'-'||attempt::text;
  insert into public.official_daily_attempt_states
    (puzzle_id,browser_key_digest,attempt_id,revision,current_progression_token,terminal_at_bats,status,started_at,updated_at,completed_at)
    values(ranked_id,repeat('b',64),attempt,9,'qa-token',facts,'completed',now(),now(),now());
  insert into public.daily_completed_results
    (submission_id,schema_version,puzzle_id,puzzle_date,puzzle_number,ruleset_version,completed_at_bats,summary)
    values(result_id,1,ranked_id,d,12345,'points-v4',
      jsonb_set(facts,'{8,hintsRevealed}','3'::jsonb),jsonb_build_object('points',4.5));
  if exists(select 1 from public.daily_nine_leaderboard_v2(ranked_id,d,12345,'points-v4',result_id,d) where is_own_entry)
  then raise exception 'Mismatched signed terminal facts admitted'; end if;

  if not exists(select 1 from public.daily_nine_leaderboard_v2(ranked_id,d,12345,'points-v4',ranked_result,d)
      where is_own_entry and not has_stored_name and rank_number=1 and total_entries=1)
    or exists(select 1 from public.daily_nine_leaderboard_v2(practice_id,d,12345,'points-v4',null,d))
    or exists(select 1 from public.daily_nine_leaderboard_v2(sibling_id,d,12345,'points-v4',ranked_result,d))
    or exists(select 1 from public.daily_nine_leaderboard_v2(ranked_id,d,12346,'points-v4',ranked_result,d))
  then raise exception 'Ranked archive eligibility or sibling isolation failed'; end if;
end $official$;
rollback;
