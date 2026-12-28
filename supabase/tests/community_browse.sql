-- Isolated QA only. Synthetic subjects, no persisted data or real publication.
begin;
set local lock_timeout='500ms';
set local statement_timeout='15s';
do $fixture$
declare
  uid uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
  author uuid; item text; challenge text; attempt uuid:=gen_random_uuid();
  ids jsonb; pitches jsonb; snapshot jsonb; facts jsonb; n int:=3;
  signature regprocedure:='public.community_browse_v1(uuid,text,text,integer,timestamptz,timestamptz,text)';
begin
  if has_function_privilege('anon',signature,'execute')
     or has_function_privilege('authenticated',signature,'execute')
     or not has_function_privilege('service_role',signature,'execute')
     or (select prosecdef or provolatile<>'s' from pg_proc where oid=signature)
     or has_column_privilege('anon','public.account_profiles','creator_key','select')
     or has_column_privilege('authenticated','public.account_profiles','creator_key','select')
     or exists(select from public.account_profiles where creator_key is null or creator_key=account_id)
    then raise exception 'Identity boundary'; end if;
  insert into auth.users(id,email,email_confirmed_at)
    select id,id::text||'@example.invalid',now() from unnest(array[uid,other]) id;
  insert into public.account_profiles(account_id,display_alias) values(uid,'José'),(other,'José');
  perform set_config('ib.qa.uid',uid::text,true);
  perform set_config('ib.qa.other',other::text,true);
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

  -- Test more listings than launch capacity without changing publication rules.
  -- 54 eligible on one profile. Exact ties and distinct instants in one millisecond.
  for j in 1..61 loop
    challenge:='custom-lineup-v2-'||gen_random_uuid();
    author:=case when j=61 then other else uid end;
    item:=case when j=61 then 'QA 100%_Café' else 'QA test '||j end;
    insert into public.custom_nine_issued_challenges
      (puzzle_id,schema_version,ruleset_version,canonical_player_ids,clue_snapshot,issued_at,display_title,creator_account_id)
      values(challenge,2,'points-v4',ids,snapshot,now()-interval '2 days',item,author);
    insert into public.community_lineups(puzzle_id,title,byline,owner_id,state,first_published_at,revision)
      values(challenge,case when j=59 then 'Outdated' else item end,
         case when j=58 then 'Stale' else 'José' end,author,
         case j when 55 then 'hidden' when 56 then 'pending' when 57 then 'unlisted' else 'public' end,
         case when j=60 then now()+interval '1 day'
              else date_trunc('second',now())-interval '1 day'+(j/3)*interval '1 microsecond' end,1);
    if j=61 then perform set_config('ib.qa.puzzle',challenge,true); end if;
  end loop;
   insert into public.custom_nine_attempt_states
     (challenge_id,browser_key_digest,attempt_id,revision,
      current_progression_token,terminal_at_bats,status,completed_at)
     values (challenge,md5(attempt::text)||md5(attempt::text||'-digest'),
       attempt,n,'fixture-token',facts,'completed',now());
   insert into public.custom_nine_completed_results
     (submission_id,challenge_id,schema_version,ruleset_version,completed_at_bats,summary,created_at)
     values (attempt::text,challenge,2,'points-v4',facts,jsonb_build_object(
       'points',4*n,'maximumPoints',4*n,'atBatsCompleted',n,
       'totalAtBats',n,'completed',true,'strikeouts',0),now()-interval '1 hour');
   for i in 1..n loop
     insert into public.custom_nine_at_bat_results
       (attempt_id,challenge_id,schema_version,ruleset_version,pitch_number,initials,
        outcome,hints_revealed,wrong_guesses,resolution,awarded_points)
       values (attempt::text,challenge,2,'points-v4',i,'P'||i,'HR',0,0,'correct',4);
   end loop;
end;
$fixture$;

set local role service_role;
do $test$
declare
  uid uuid:=current_setting('ib.qa.uid'); other uuid:=current_setting('ib.qa.other');
  id text:=current_setting('ib.qa.puzzle'); k uuid; k2 uuid;
  a jsonb; b jsonb; cur jsonb; actual text[]; expected text[]; direction text; pg int;
begin
  select creator_key into strict k from public.account_profiles where account_id=uid;
  select creator_key into strict k2 from public.account_profiles where account_id=other;
  if k=k2 or k=uid or k2=other then raise exception 'Private or shared key'; end if;
  a:=public.community_browse_v1(k2,' 100%_CAFE ');
  if jsonb_array_length(a->'items') is distinct from 1
    or a-array['asOf','items','nextCursor']<>'{}' or a->>'nextCursor' is not null
    or a#>>'{items,0,puzzleId}' is distinct from id
    or a#>>'{items,0,creatorKey}' is distinct from k2::text
    or a#>>'{items,0,creator}' is distinct from 'José'
    or a#>>'{items,0,plays}' is distinct from '1' or a#>>'{items,0,weekPlays}' is distinct from '1'
    or (a#>>'{items,0,average}')::numeric is distinct from 12
    or (a#>'{items,0}')-array['puzzleId','title','creator','creatorKey','atBats','publishedAt','plays','weekPlays','average']<>'{}'
    or public.community_browse_v1(k,'%')->'items' is distinct from '[]'::jsonb
    or public.community_browse_v1(k2,'joSE')->'items' is distinct from a->'items'
    or public.community_browse_v1(other) is distinct from public.community_browse_v1(gen_random_uuid())
    or public.community_browse_v1(k,'test 54','oldest')->'items'->0->>'title' is distinct from 'QA test 54'
    then raise exception 'Collection, search, payload or stats mismatch'; end if;

  foreach direction in array array['newest','oldest'] loop
    actual:='{}'; cur:=null;
    for pg in 1..3 loop
      b:=public.community_browse_v1(k,'',direction,20,
          (cur->>'asOf')::timestamptz,(cur->>'afterAt')::timestamptz,cur->>'afterId');
      cur:=b->'nextCursor';
      if jsonb_array_length(b->'items') is distinct from (case when pg=3 then 14 else 20 end)
         or (pg=3) is distinct from (cur='null'::jsonb)
         or (pg<3 and (cur-array['asOf','afterAt','afterId']<>'{}'
            or cur->>'asOf' is distinct from b->>'asOf'
            or cur->>'afterAt' is distinct from b#>>'{items,19,publishedAt}'
            or cur->>'afterId' is distinct from b#>>'{items,19,puzzleId}'))
        then raise exception 'Page boundary'; end if;
      actual:=actual||array(select value->>'puzzleId' from jsonb_array_elements(b->'items'));
    end loop;
    select array_agg(puzzle_id order by case when direction='newest' then first_published_at end desc,
       case when direction='oldest' then first_published_at end,puzzle_id)
      into expected from public.community_lineups where owner_id=uid
        and substring(title from '^QA test ([0-9]+)$')::int between 1 and 54;
    if actual is distinct from expected then raise exception 'Lost, repeated or ineligible row'; end if;
  end loop;
  cur:=public.community_browse_v1(k,p_limit=>4)->'nextCursor';
  update public.account_profiles set show_anonymous=true where account_id=uid;
  if public.community_browse_v1(k,'','newest',20,(cur->>'asOf')::timestamptz,
     (cur->>'afterAt')::timestamptz,cur->>'afterId')->'items' is distinct from '[]'::jsonb
    then raise exception 'Expired visibility on next page'; end if;
  if (public.community_browse_v1()#>'{items,0}')-'creatorKey'
        is distinct from public.community_directory_v1()#>'{items,0}'
    then raise exception 'Directory parity'; end if;
end;
$test$;
reset role;
-- Leave room for the real publisher without changing its global count guard.
update public.community_lineups set state='unlisted' where owner_id=current_setting('ib.qa.uid')::uuid;
set local role service_role;
do $renamed$
declare
  other uuid:=current_setting('ib.qa.other'); id text:=current_setting('ib.qa.puzzle');
  original uuid; renamed uuid; a jsonb;
begin
  select creator_key into strict original from public.account_profiles where account_id=other;
  insert into public.account_profiles(account_id,display_alias,show_anonymous,updated_at)
    values(other,'Renamed',false,now())
    on conflict(account_id) do update set display_alias=excluded.display_alias,
      show_anonymous=excluded.show_anonymous,updated_at=excluded.updated_at
    returning creator_key into renamed;
  if original is distinct from renamed
    or public.community_browse_v1(original) is distinct from public.community_browse_v1(gen_random_uuid())
    then raise exception 'Stale credit or key change on upsert'; end if;
  perform public.community_owner_v2(id,other,'submit',1,'QA 100%_Café','Renamed');
  a:=public.community_browse_v1(original);
  if a#>>'{items,0,creator}' is distinct from 'Renamed'
    or a#>>'{items,0,creatorKey}' is distinct from original::text
    or a#>>'{items,0,puzzleId}' is distinct from id
    or public.community_browse_v1(original,'José')->'items' is distinct from '[]'::jsonb
    then raise exception 'Old creator link after republication'; end if;
  perform public.community_owner_v2(id,other,'unlist',2);
  if public.community_browse_v1(original)->'items' is distinct from '[]'::jsonb
    then raise exception 'Unlisted'; end if;
  perform public.community_owner_v2(id,other,'submit',3,'QA 100%_Café','Renamed');
  if public.admin_community_hide_v1(id,4) is distinct from true
    then raise exception 'Admin removal failed'; end if;
  if public.community_browse_v1(original) is distinct from public.community_browse_v1(gen_random_uuid())
    then raise exception 'Last listing removed'; end if;
  for i in 1..7 loop
    begin
      case i
        when 1 then perform public.community_browse_v1(p_limit=>21);
        when 2 then perform public.community_browse_v1(p_limit=>null);
        when 3 then perform public.community_browse_v1(p_search=>repeat('a',101));
        when 4 then perform public.community_browse_v1(p_order=>'unknown');
        when 5 then perform public.community_browse_v1(p_as_of=>now()+interval '1 day');
        when 6 then perform public.community_browse_v1(p_after_id=>id);
        when 7 then perform public.community_browse_v1(p_as_of=>now(),p_after_at=>now(),p_after_id=>'bad');
      end case;
      raise exception 'Accepted invalid input %',i;
    exception when invalid_parameter_value then null; end;
  end loop;
end;
$renamed$;
rollback;
