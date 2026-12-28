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
  if exists(select from pg_proc p where p.oid in (
      'public.community_owner_v2(text,uuid,text,integer,text,text)'::regprocedure,
      'public.moderate_community_v1(text,integer,text)'::regprocedure)
      and (strpos(p.prosrc,'community-capacity')=0 or
           strpos(p.prosrc,'community-capacity')>=strpos(lower(p.prosrc),'for update')))
    then raise exception 'Concurrent approvals require capacity lock before row lock'; end if;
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
      or has_function_privilege('authenticated','public.community_owner_v2(text,uuid,text,integer,text,text)','execute')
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
  if public.community_owner_v2(id,other_id,'status') is not null
    or public.community_owner_v2(id,other_id,'submit',0,'QA fixture lineup','QA Owner') is not null
    or public.community_owner_v2(id,owner_id,'approve') is not null
    or public.community_owner_v2(id,owner_id,'status')->>'state' is distinct from 'unlisted'
    or public.community_owner_v2(id,owner_id,'submit',0,'QA fixture lineup','Fake')->>'error' is distinct from 'stale'
    then raise exception 'Unauthorized access'; end if;
  if exists(select from pg_proc p where proname in ('community_owner_v2','admin_community_list_v1','admin_community_hide_v1')
      and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute')
        or not has_function_privilege('service_role',p.oid,'execute') or p.prosecdef))
    then raise exception 'bad role isolation'; end if;
  meta:=public.community_owner_v2(id,owner_id,'submit',0,'QA fixture lineup','QA Owner');
  if meta is distinct from '{"state":"public","creator":"QA Owner","title":"QA fixture lineup","revision":1}'::jsonb
    or public.community_owner_v2(id,owner_id,'submit',0,'QA fixture lineup','QA Owner') is distinct from meta
    or public.community_owner_v2(id,owner_id,'unlist',0)->>'error' is distinct from 'stale'
    then raise exception 'Invalid publication or replay'; end if;
  perform public.report_community_v1(id,other_id,'spam');
  perform public.report_community_v1(id,other_id,'spam');
  if not public.admin_community_list_v1() @> jsonb_build_array(jsonb_build_object('puzzle_id',id,'reports',1))
    then raise exception 'Report removed or duplicated listing'; end if;
  perform public.community_owner_v2(id,owner_id,'unlist',1);
  if public.admin_community_hide_v1(id,2) then raise exception 'Unlisted moderation'; end if;
  perform public.community_owner_v1(id,owner_id,'submit',2,'QA fixture lineup','QA Owner');
  if exists(select from public.community_lineups where puzzle_id=id and state<>'pending')
    then raise exception 'legacy intent'; end if;
  perform public.community_owner_v2(id,owner_id,'submit',3,'QA fixture lineup','QA Owner');
  if public.admin_community_hide_v1(id,1) then raise exception 'Stale removal'; end if;
  if not public.admin_community_hide_v1(id,4) then raise exception 'Removal failed'; end if;
  if public.community_owner_v2(id,owner_id,'submit',5,'QA fixture lineup','QA Owner')->>'error' is distinct from 'blocked'
    or public.community_owner_v1(id,owner_id,'unlist',5)->>'error' is distinct from 'blocked'
    or exists(select from public.community_current where puzzle_id=id)
    or (select count(*) from public.community_events where puzzle_id=id)<>5
    or not exists(select from public.custom_nine_issued_challenges where puzzle_id=id and display_title='QA fixture lineup')
    then raise exception 'Moderation or issuance changed'; end if;
end;
$$;
reset role;
set local statement_timeout='15s';
do $test$
declare
  fixture_owner uuid:=gen_random_uuid(); id uuid; p jsonb; c jsonb; r jsonb;
  ids jsonb; pitches jsonb; snap jsonb;
begin
  if has_function_privilege('anon','public.issue_community_draft_v2(uuid,uuid,integer,jsonb,jsonb,text)','execute')
    or has_function_privilege('authenticated','public.issue_community_draft_v2(uuid,uuid,integer,jsonb,jsonb,text)','execute')
    or not has_function_privilege('service_role','public.issue_community_draft_v2(uuid,uuid,integer,jsonb,jsonb,text)','execute')
    then raise exception 'wrong privileges'; end if;
  insert into auth.users(id,email,email_confirmed_at) values(fixture_owner,fixture_owner::text||'@example.invalid',now());
  insert into public.account_profiles(account_id,display_alias) values(fixture_owner,'QA Owner');
  select jsonb_agg('player-'||s order by s),
    jsonb_agg(jsonb_build_object('pitchNumber',s,'canonicalPlayerId','player-'||s,
      'initials','P'||s,'hintValues',jsonb_build_array('2000s','Mets','SS','HR 123')) order by s)
    into ids,pitches from generate_series(1,3) s;
  snap:=jsonb_build_object('schemaVersion',1,'hintLayout',jsonb_build_array(
     jsonb_build_object('slot',1,'hintType','main_decade','displayLabel','Decade'),
     jsonb_build_object('slot',2,'hintType','teams','displayLabel','Teams'),
     jsonb_build_object('slot',3,'hintType','position','displayLabel','Position'),
     jsonb_build_object('slot',4,'hintType','stats','displayLabel','Stats')),'pitches',pitches);
  for i in 1..3 loop
    id:=gen_random_uuid();
    select jsonb_build_object('title','QA draft '||i,'strikeLimit',3,'slots',
      jsonb_agg(jsonb_build_object('playerId',v,'displayName','Fixture player','label','Fixture player') order by ord))
      into p from jsonb_array_elements_text(ids) with ordinality t(v,ord);
    c:=jsonb_build_object('schema_version',2,'ruleset_version','points-v4','strike_limit',3,
      'canonical_player_ids',ids,'clue_snapshot',snap,'puzzle_id','custom-lineup-v2-'||id,'creator_account_id',fixture_owner,
      'display_title',p->>'title','owner_capability_digest',null,'issued_at',now());
    perform public.save_account_custom_lineup_draft(fixture_owner,id,0,p);
    if i=1 then perform public.issue_account_custom_lineup_draft(fixture_owner,id,1,p,c); end if;
    r:=public.issue_community_draft_v2(fixture_owner,id,1,p,c,case when i=2 then 'Old name' else 'QA Owner' end);
    if r->>'puzzleId' is distinct from c->>'puzzle_id' or (r ? 'submitted')<>(i=3)
      then raise exception 'unexpected receipt %',i; end if;
    r:=public.issue_community_draft_v2(fixture_owner,id,1,p,c,'QA Owner');
    if r ? 'submitted' or r->>'kind' is distinct from 'issued' then raise exception 'recovery'; end if;
    if (select count(*) from public.community_lineups where owner_id=fixture_owner and state='public')
      <> (case when i=3 then 1 else 0 end) then raise exception 'incorrect submissions'; end if;
  end loop;
end;
$test$;
rollback;
