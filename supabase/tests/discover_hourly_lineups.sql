-- Run only in isolated QA. All fixtures and snapshot replacements roll back.
begin;
set local lock_timeout='500ms';
set local statement_timeout='15s';
do $fixture$
declare
  uid uuid:=gen_random_uuid();
  item text; challenge text; attempt uuid;
  ids jsonb; pitches jsonb; snapshot jsonb; facts jsonb; n int:=3;
  edition text:='daily-ed-v1-'||gen_random_uuid();
  d date:=(now() at time zone 'America/Los_Angeles')::date-1;
  cutoff timestamptz:=date_trunc('hour',statement_timestamp() at time zone 'UTC') at time zone 'UTC';
  signature regprocedure:='public.discover_highlights_v1(date,date,text[])';
  subject text;
begin
  foreach subject in array array['anon','authenticated','service_role'] loop
    if has_function_privilege(subject,signature,'execute')<>(subject='service_role')
      or has_table_privilege(subject,'public.discover_lineup_activity','select')<>(subject='service_role')
      or has_table_privilege(subject,'public.discover_lineup_activity','insert,update,delete,truncate')
      or has_function_privilege(subject,'private.refresh_discover_lineup_activity_v1()','execute')
      then raise exception 'Unexpected permissions for %',subject; end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid='public.discover_lineup_activity'::regclass)
    or (select prosecdef or provolatile<>'s' from pg_proc where oid=signature)
    then raise exception 'Access policy'; end if;

  insert into auth.users(id,email,email_confirmed_at) values(uid,uid::text||'@example.invalid',now());
  insert into public.account_profiles(account_id,display_alias) values(uid,'QA Fan');
  perform set_config('ib.qa.edition',edition,true);
  perform set_config('ib.qa.uid',uid::text,true);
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
  for j in 1..6 loop
    challenge:='custom-lineup-v2-'||gen_random_uuid();
    item:='QA pick '||j;
    perform set_config('ib.qa.p'||j,challenge,true);
    insert into public.custom_nine_issued_challenges
      (puzzle_id,schema_version,ruleset_version,canonical_player_ids,clue_snapshot,issued_at,display_title,creator_account_id)
      values(challenge,2,'points-v4',ids,snapshot,now()-interval '3 days',item,uid);
    insert into public.community_lineups(puzzle_id,title,byline,owner_id,state,first_published_at,revision)
      values(challenge,item,'QA Fan',uid,case when j=6 then 'unlisted' else 'public' end,
        cutoff-interval '2 days'+j*interval '1 minute',1);
    attempt:=gen_random_uuid();
    insert into public.custom_nine_attempt_states
      (challenge_id,browser_key_digest,attempt_id,revision,
       current_progression_token,terminal_at_bats,status,completed_at,creator_seen)
      values(challenge,md5(attempt::text)||md5(attempt::text||'-digest'),attempt,n,
        'fixture-token',facts,'completed',now(),j=5);
    insert into public.custom_nine_completed_results
      (submission_id,challenge_id,schema_version,ruleset_version,completed_at_bats,summary,created_at)
      values(attempt::text,challenge,2,'points-v4',facts,jsonb_build_object(
        'points',4*n,'maximumPoints',4*n,'atBatsCompleted',n,'totalAtBats',n,'completed',true,'strikeouts',0),
        case j when 1 then cutoff-interval '24 hours' when 3 then cutoff-interval '24 hours 1 second'
          when 4 then cutoff else cutoff-interval '1 hour' end);
   for i in 1..n loop
     insert into public.custom_nine_at_bat_results
       (attempt_id,challenge_id,schema_version,ruleset_version,pitch_number,initials,
        outcome,hints_revealed,wrong_guesses,resolution,awarded_points)
       values (attempt::text,challenge,2,'points-v4',i,'P'||i,'HR',0,0,'correct',4);
   end loop;
  end loop;
  snapshot:=jsonb_set(snapshot,'{pitches}',(select jsonb_agg(jsonb_build_object('pitchNumber',i,
    'canonicalPlayerId','fixture-'||i,'initials','AB','hintValues',array['1980s','NYM','CF','3 HR']))
    from generate_series(1,9) i));
  insert into public.official_daily_publications
    (puzzle_id,puzzle_date,puzzle_number,edition_key,edition_number,title,schema_version,
     ruleset_version,clue_snapshot,issued_at,competition_mode)
    values(edition,d,256,'qa-'||gen_random_uuid(),12345678,'QA themed',1,'points-v4',snapshot,cutoff-interval '2 days','ranked');
  insert into public.daily_completed_results
    (submission_id,schema_version,puzzle_id,puzzle_date,puzzle_number,ruleset_version,completed_at_bats,summary,created_at)
    select gen_random_uuid()::text,1,edition,d,case when i=3 then 257 else 256 end,
      'points-v4','[]','{"points":12}',cutoff-interval '1 hour' from generate_series(1,3) i;
  perform private.refresh_discover_lineup_activity_v1();
  -- Isolate the read assertions from unrelated QA activity.
  delete from public.discover_lineup_activity where puzzle_id<>edition
    and puzzle_id not in (select puzzle_id from public.community_lineups where owner_id=uid);
  if (select count(*) from public.discover_lineup_activity)<>3
    then raise exception 'Window, creator or publication filter'; end if;
end;
$fixture$;

set local role service_role;
do $hot$
declare
  a jsonb;
  edition text:=current_setting('ib.qa.edition');
begin
  a:=public.discover_highlights_v1(current_date-3,current_date,null);
  if a->>'kind' is distinct from 'hot' or jsonb_array_length(a->'items') is distinct from 3
    or a#>>'{items,0,puzzle_id}' is distinct from edition or a#>>'{items,0,plays}' is distinct from '2'
    or a#>>'{items,1,puzzleId}' is distinct from current_setting('ib.qa.p2')
    or a#>>'{items,2,puzzleId}' is distinct from current_setting('ib.qa.p1')
    or a#>>'{items,1,plays}' is distinct from '1' or a#>>'{items,1,creatorKey}' is null
    or a::text like '%'||current_setting('ib.qa.uid')||'%' or a::text~'snapshot|canonical|submission|summary|account'
    then raise exception 'Wrong order, identity, play count or disclosure'; end if;
  if jsonb_array_length(public.discover_highlights_v1(current_date-3,current_date,'{}')->'items')<>2
    or jsonb_array_length(public.discover_highlights_v1(current_date-3,current_date,array[edition])->'items')<>3
    then raise exception 'Deployment selection'; end if;
  -- New readers must preserve both v1 admission modes and the existing tie order.
  a:=public.discover_lineups_v2(current_date-3,current_date,null,null,false,null,null);
  if a->>'kind' is distinct from 'hot' or jsonb_array_length(a->'items') is distinct from 3
    or a#>>'{items,0,puzzle_id}' is distinct from edition or a#>>'{items,0,plays}' is distinct from '2'
    or a#>>'{items,1,puzzleId}' is distinct from current_setting('ib.qa.p2')
    or a#>>'{items,2,puzzleId}' is distinct from current_setting('ib.qa.p1')
    or a#>>'{items,2,rank}' is distinct from '3'
    or a::text like '%'||current_setting('ib.qa.uid')||'%' or a::text~'snapshot|canonical|submission|summary|account'
    or jsonb_array_length(public.discover_lineups_v2(current_date-3,current_date,'{}',null,false,null,null)->'items') is distinct from 2
    or jsonb_array_length(public.discover_lineups_v2(current_date-3,current_date,array[edition],null,false,null,null)->'items') is distinct from 3
    then raise exception 'Ranked selection or disclosure'; end if;
end;
$hot$;

reset role;
update public.community_lineups set state='unlisted' where puzzle_id=current_setting('ib.qa.p2');
do $withdraw$
declare a jsonb;
begin
  a:=public.discover_highlights_v1(current_date-3,current_date,null);
  if a->>'kind' is distinct from 'hot' or jsonb_array_length(a->'items')<>2 or a::text like '%'||current_setting('ib.qa.p2')||'%'
    then raise exception 'Withdrawal'; end if;
  a:=public.discover_highlights_v1(current_date-3,current_date,'{}');
  if a->>'kind' is distinct from 'recent' or jsonb_array_length(a->'items')<>3 or a::text like '%"plays"%'
    or a::text like '%'||current_setting('ib.qa.p2')||'%' then raise exception 'Fallback'; end if;
  a:=public.discover_lineups_v2(current_date-3,current_date,null,null,false,null,null);
  if a->>'kind' is distinct from 'hot' or jsonb_array_length(a->'items') is distinct from 2
    or a#>>'{items,1,rank}' is distinct from '2'
    or a#>>'{items,1,puzzleId}' is distinct from current_setting('ib.qa.p1')
    then raise exception 'Recheck withdrawal before assigning ranks'; end if;
  a:=public.discover_lineups_v2(current_date-3,current_date,'{}',null,false,null,null);
  if a->>'kind' is distinct from 'recent' or jsonb_array_length(a->'items')<4
    or a::text~'"(plays|rank)"' or a::text like '%'||current_setting('ib.qa.p2')||'%'
    then raise exception 'Recent depth or withdrawal'; end if;
  update public.discover_lineup_activity set as_of=now()-interval '2 hours';
  if public.discover_highlights_v1(current_date-3,current_date,null)->>'kind' is distinct from 'recent'
    then raise exception 'Stale snapshot'; end if;
end;
$withdraw$;
rollback;
