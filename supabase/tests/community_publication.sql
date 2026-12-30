-- Run only in isolated QA; synthetic users, lineups and moderation changes are rolled back.
begin;
set local lock_timeout='500ms';
set local statement_timeout='15s';
do $fixture$
declare
  owner_id uuid:=gen_random_uuid(); foreign_id uuid:=gen_random_uuid();
  challenge text:='custom-lineup-v2-'||gen_random_uuid()::text;
  legacy text:='custom-lineup-v2-'||gen_random_uuid()::text;
  ids jsonb; pitches jsonb; snap jsonb;
begin
  insert into auth.users(id,email,email_confirmed_at) values
    (owner_id,owner_id::text||'@example.invalid',now()),
    (foreign_id,foreign_id::text||'@example.invalid',now());
  select jsonb_agg('player-'||s order by s),
    jsonb_agg(jsonb_build_object('pitchNumber',s,'canonicalPlayerId','player-'||s,
      'initials','P'||s,'hintValues',jsonb_build_array('2000s','Mets','SS','HR 123')) order by s)
    into ids,pitches from generate_series(1,3) s;
  snap:=jsonb_build_object('schemaVersion',1,'hintLayout',jsonb_build_array(
     jsonb_build_object('slot',1,'hintType','main_decade','displayLabel','Decade'),
     jsonb_build_object('slot',2,'hintType','teams','displayLabel','Teams'),
     jsonb_build_object('slot',3,'hintType','position','displayLabel','Position'),
     jsonb_build_object('slot',4,'hintType','stats','displayLabel','Stats')),'pitches',pitches);
  insert into public.custom_nine_issued_challenges
    (puzzle_id,schema_version,ruleset_version,canonical_player_ids,clue_snapshot,issued_at,display_title,creator_account_id)
  values(challenge,2,'points-v4',ids,snap,now(),'QA fixture lineup',owner_id),
    (legacy,2,'points-v4',ids,snap,now(),'QA old lineup',null);
  insert into public.account_profiles(account_id,display_alias) values(owner_id,'QA Owner');
  perform set_config('ib.qa.owner',owner_id::text,true);
  perform set_config('ib.qa.other',foreign_id::text,true);
  perform set_config('ib.qa.puzzle',challenge,true);
  if has_function_privilege('service_role','public.moderate_community_v1(text,integer,text)','execute')
      or has_function_privilege('authenticated','public.community_owner_v1(text,uuid,text,integer,text,text)','execute')
      or has_function_privilege('anon','public.report_community_v1(text,uuid,text)','execute')
      or has_table_privilege('authenticated','public.community_current','select')
      or has_table_privilege('anon','public.community_lineups','select,insert,update,delete')
      or has_table_privilege('authenticated','public.community_reports','select,insert,update,delete')
      or exists(select from pg_class where relnamespace='public'::regnamespace and relname like 'community_%'
           and relkind='r' and not relrowsecurity)
    then raise exception 'Bad role isolation'; end if;
end;
$fixture$;
set local role service_role;
do $$
declare owner_id uuid:=current_setting('ib.qa.owner'); other_id uuid:=current_setting('ib.qa.other');
  id text:=current_setting('ib.qa.puzzle'); meta jsonb;
begin
  if public.community_owner_v1(id,other_id,'status') is not null
    or public.community_owner_v1(id,other_id,'submit',0,'QA fixture lineup','QA Owner') is not null
    or public.community_owner_v1(id,owner_id,'approve') is not null
    or public.community_owner_v1(id,owner_id,'status')->>'state' is distinct from 'unlisted'
    or public.community_owner_v1(id,owner_id,'submit',0,'QA fixture lineup','Fake')->>'error' is distinct from 'stale'
    then raise exception 'Unauthorized access'; end if;
  meta:=public.community_owner_v1(id,owner_id,'submit',0,'QA fixture lineup','QA Owner');
  if meta is distinct from '{"state":"pending","creator":"QA Owner","title":"QA fixture lineup","revision":1}'::jsonb
    or public.community_owner_v1(id,owner_id,'submit',0,'QA fixture lineup','QA Owner') is distinct from meta
    or public.community_owner_v1(id,owner_id,'unlist',0)->>'error' is distinct from 'stale'
    or public.report_community_v1(id,other_id,'spam')<>'missing'
    then raise exception 'Invalid pending or replay behavior'; end if;
end;
$$;
reset role;
do $$
declare uid uuid:=current_setting('ib.qa.owner'); reporter uuid:=current_setting('ib.qa.other');
  id text:=current_setting('ib.qa.puzzle'); original timestamptz;
begin
  if public.moderate_community_v1(id,0,'approve') then raise exception 'Stale approval'; end if;
  if not public.moderate_community_v1(id,1,'approve') then raise exception 'Approval failed'; end if;
  select first_published_at into strict original from public.community_current where puzzle_id=id and state='public';
  perform public.report_community_v1(id,reporter,'abuse');
  perform public.report_community_v1(id,reporter,'abuse');
  if (select count(*) from public.community_reports where puzzle_id=id)<>1 then raise exception 'Report count'; end if;
  update public.account_profiles set display_alias='Other' where account_id=uid;
  if exists(select from public.community_current where puzzle_id=id)
    or public.community_owner_v1(id,uid,'status')->>'state' is distinct from 'changed'
    then raise exception 'Stale public credit'; end if;
  perform public.community_owner_v1(id,uid,'submit',2,'QA fixture lineup','Other');
  update public.account_profiles set show_anonymous=true where account_id=uid;
  if public.moderate_community_v1(id,3,'approve') then raise exception 'Anonymous byline'; end if;
  perform public.community_owner_v1(id,uid,'unlist',3);
  update public.account_profiles set show_anonymous=false where account_id=uid;
  if public.moderate_community_v1(id,3,'approve') or exists(select from public.community_current where puzzle_id=id)
    then raise exception 'Unlisting failed'; end if;
  perform public.community_owner_v1(id,uid,'submit',4,'QA fixture lineup','Other');
  if not public.moderate_community_v1(id,5,'approve') then raise exception 'Relist failed'; end if;
  if original is distinct from (select first_published_at from public.community_current where puzzle_id=id)
    then raise exception 'Recency bump'; end if;
  perform public.moderate_community_v1(id,6,'hide');
  if public.community_owner_v1(id,uid,'unlist',7)->>'error' is distinct from 'blocked'
    or public.community_owner_v1(id,uid,'submit',7,'QA fixture lineup','Other')->>'error' is distinct from 'blocked'
    or exists(select from public.community_current where puzzle_id=id)
    or (select count(*) from public.community_events where puzzle_id=id)<>7
    or not exists(select from public.custom_nine_issued_challenges where puzzle_id=id and display_title='QA fixture lineup')
    then raise exception 'Moderation or issuance changed'; end if;
end;
$$;
rollback;
