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
rollback;
