-- Isolated QA only, transaction rollback. Exercise all supported lengths at launch capacity.
begin;
set local statement_timeout='15s';
do $$
declare
 uid uuid:=gen_random_uuid(); j integer; n integer; i integer; challenge text; attempt uuid;
 ids jsonb; pitches jsonb; snapshot jsonb; facts jsonb;
begin
 if has_function_privilege('anon','public.community_directory_v1()','execute')
   or has_function_privilege('authenticated','public.community_directory_v1()','execute')
   then raise exception 'Browser has direct access'; end if;
 insert into auth.users(id,email,email_confirmed_at) values(uid,uid::text||'@example.invalid',now());
 insert into public.account_profiles(account_id,display_alias) values(uid,'Test Author');
 for j in 1..51 loop
   n:=(j-1)%10+1;
   challenge := 'custom-lineup-v2-' || gen_random_uuid()::text;
   attempt := gen_random_uuid();
   select jsonb_agg('player-'||s order by s) into ids from generate_series(1,n) s;
   select jsonb_agg(jsonb_build_object('pitchNumber',s,'canonicalPlayerId','player-'||s,
      'initials','P'||s,'hintValues',jsonb_build_array('2000s','Mets','SS','HR 123')) order by s)
     into pitches from generate_series(1,n) s;
   snapshot := jsonb_build_object('schemaVersion',1,'hintLayout',jsonb_build_array(
     jsonb_build_object('slot',1,'hintType','main_decade','displayLabel','Decade'),
     jsonb_build_object('slot',2,'hintType','teams','displayLabel','Teams'),
     jsonb_build_object('slot',3,'hintType','position','displayLabel','Position'),
     jsonb_build_object('slot',4,'hintType','stats','displayLabel','Stats')),
     'pitches',pitches);
   select jsonb_agg(jsonb_build_object('pitchNumber',s,'initials','P'||s,
     'outcome','HR','hintsRevealed',0,'wrongGuesses',0,'resolution','correct') order by s)
     into facts from generate_series(1,n) s;
   insert into public.custom_nine_issued_challenges
     (puzzle_id,schema_version,ruleset_version,canonical_player_ids,clue_snapshot,issued_at,display_title,creator_account_id)
     values (challenge,2,'points-v4',ids,snapshot,now(),'Test '||j,uid);
   if j<=50 then
     insert into public.community_lineups(puzzle_id,title,byline,owner_id,state,first_published_at,revision)
       values(challenge,'Test '||j,'Test Author',uid,'public',now()-interval '2 seconds',2);
   end if;
   if j=1 then continue; end if;
   insert into public.custom_nine_attempt_states
     (challenge_id,browser_key_digest,attempt_id,revision,
      current_progression_token,terminal_at_bats,status,completed_at)
     values (challenge,md5(attempt::text)||md5(attempt::text||'-digest'),
       attempt,n,'fixture-token',facts,'completed',now());
   insert into public.custom_nine_completed_results
     (submission_id,challenge_id,schema_version,ruleset_version,completed_at_bats,summary,created_at)
     values (attempt::text,challenge,2,'points-v4',facts,jsonb_build_object(
       'points',4*n,'maximumPoints',4*n,'atBatsCompleted',n,
       'totalAtBats',n,'completed',true,'strikeouts',0),now()-case when j=2 then interval '169 hours' else interval '1 hour' end);
   for i in 1..n loop
     insert into public.custom_nine_at_bat_results
       (attempt_id,challenge_id,schema_version,ruleset_version,pitch_number,initials,
        outcome,hints_revealed,wrong_guesses,resolution,awarded_points)
       values (attempt::text,challenge,2,'points-v4',i,'P'||i,'HR',0,0,'correct',4);
   end loop;
 end loop;
end;
$$;
set local role service_role;
do $$
declare snapshot jsonb:=public.community_directory_v1(); item jsonb;
begin
 if jsonb_array_length(snapshot->'items') is distinct from 50 then raise exception 'Capacity'; end if;
 for item in select value from jsonb_array_elements(snapshot->'items') loop
   if item->>'creator' is distinct from 'Test Author' or item->>'title'='Test 51'
     or item-array['creator','puzzleId','title','publishedAt','atBats','plays','weekPlays','average']<>'{}'
     or (item->>'plays')::int is distinct from (case when item->>'title'='Test 1' then 0 else 1 end)
     or (item->>'average')::numeric is distinct from
       (case when item->>'title'<>'Test 1' then (item->>'atBats')::int*4 end)
     or (item->>'weekPlays')::int is distinct from
       (case when item->>'title' in ('Test 1','Test 2') then 0 else 1 end)
     then raise exception 'Directory isolation or aggregate mismatch'; end if;
 end loop;
end;
$$;
explain (analyze, buffers) select public.community_directory_v1();
rollback;
