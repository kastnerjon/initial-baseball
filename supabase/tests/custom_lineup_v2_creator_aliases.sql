-- Run only in isolated QA; synthetic users, lineups and alias changes are rolled back.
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
  perform set_config('ib.qa.alias_owner',owner_id::text,true);
  perform set_config('ib.qa.alias_foreign',foreign_id::text,true);
  perform set_config('ib.qa.alias_challenge',challenge,true);
  perform set_config('ib.qa.alias_legacy',legacy,true);
  if exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='custom_lineup_v2_creator_aliases' and not c.relrowsecurity)
    or has_table_privilege('anon','public.custom_lineup_v2_creator_aliases','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','public.custom_lineup_v2_creator_aliases','SELECT,INSERT,UPDATE,DELETE')
    or has_function_privilege('anon','public.set_custom_lineup_v2_creator_alias_v1(text,uuid,text)','EXECUTE')
    or has_function_privilege('authenticated','public.set_custom_lineup_v2_creator_alias_v1(text,uuid,text)','EXECUTE')
    or has_function_privilege('anon','public.read_custom_lineup_v2_metadata_v1(text,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.read_custom_lineup_v2_metadata_v1(text,uuid)','EXECUTE')
  then raise exception 'Creator alias role isolation failed'; end if;
end;
$fixture$;
set local role service_role;
do $test$
declare
  owner_id uuid:=current_setting('ib.qa.alias_owner')::uuid;
  foreign_id uuid:=current_setting('ib.qa.alias_foreign')::uuid;
  challenge text:=current_setting('ib.qa.alias_challenge');
  legacy text:=current_setting('ib.qa.alias_legacy');
  meta jsonb;
begin
  meta:=public.read_custom_lineup_v2_metadata_v1(challenge,null);
  if meta is distinct from '{"title":"QA fixture lineup","creatorAlias":null}'::jsonb
    or public.read_custom_lineup_v2_metadata_v1(challenge,foreign_id) is not null
    or public.read_custom_lineup_v2_metadata_v1('missing',null) is not null
    or public.set_custom_lineup_v2_creator_alias_v1(challenge,foreign_id,'Intruder')
    or public.set_custom_lineup_v2_creator_alias_v1(legacy,owner_id,'Intruder')
    or public.set_custom_lineup_v2_creator_alias_v1(challenge,null,'Intruder')
  then raise exception 'Default/private ownership invalid'; end if;
  if not public.set_custom_lineup_v2_creator_alias_v1(challenge,owner_id,'Fixture Alias')
    or public.set_custom_lineup_v2_creator_alias_v1(challenge,owner_id,' Bad ')
    or public.set_custom_lineup_v2_creator_alias_v1(challenge,owner_id,repeat('x',33))
    or public.set_custom_lineup_v2_creator_alias_v1(challenge,foreign_id,null)
  then raise exception 'Alias validation or owner write failed'; end if;
  meta:=public.read_custom_lineup_v2_metadata_v1(challenge,null);
  if meta is distinct from '{"title":"QA fixture lineup","creatorAlias":"Fixture Alias"}'::jsonb
    or public.read_custom_lineup_v2_metadata_v1(challenge,owner_id) is distinct from meta
  then raise exception 'Attribution projection invalid'; end if;
  if not public.set_custom_lineup_v2_creator_alias_v1(challenge,owner_id,'Renamed')
    or not public.set_custom_lineup_v2_creator_alias_v1(challenge,owner_id,null)
    or not public.set_custom_lineup_v2_creator_alias_v1(challenge,owner_id,null)
  then raise exception 'Alias rename/remove failed'; end if;
  if public.read_custom_lineup_v2_metadata_v1(challenge,null)->'creatorAlias' is distinct from 'null'::jsonb
    or not public.set_custom_lineup_v2_creator_alias_v1(challenge,owner_id,'Before deletion')
  then raise exception 'Alias revocation failed'; end if;
end;
$test$;
reset role;
-- Delete only the newly generated transaction-scoped fixture account.
delete from auth.users where id=current_setting('ib.qa.alias_owner')::uuid;
do $deleted$
begin
  if exists(select from public.custom_lineup_v2_creator_aliases where puzzle_id=current_setting('ib.qa.alias_challenge'))
    or not exists(select from public.custom_nine_issued_challenges
      where puzzle_id=current_setting('ib.qa.alias_challenge') and creator_account_id is null)
    or public.read_custom_lineup_v2_metadata_v1(current_setting('ib.qa.alias_challenge'),null)->'creatorAlias'
      is distinct from 'null'::jsonb
  then raise exception 'Account deletion failed to revoke attribution without deleting lineup'; end if;
end;
$deleted$;
rollback;
