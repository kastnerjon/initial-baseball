-- Isolated QA only. Exercise both serialization orders against the actual issuance functions.
begin;
set local statement_timeout='15s';
do $test$
declare
  fixture_owner uuid:=gen_random_uuid(); id uuid; p jsonb; c jsonb; r jsonb;
  ids jsonb; pitches jsonb; snap jsonb;
begin
  if has_function_privilege('anon','public.issue_community_draft_v1(uuid,uuid,integer,jsonb,jsonb,text)','execute')
    or has_function_privilege('authenticated','public.issue_community_draft_v1(uuid,uuid,integer,jsonb,jsonb,text)','execute')
    or not has_function_privilege('service_role','public.issue_community_draft_v1(uuid,uuid,integer,jsonb,jsonb,text)','execute')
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
    r:=public.issue_community_draft_v1(fixture_owner,id,1,p,c,case when i=2 then 'Old name' else 'QA Owner' end);
    if r->>'puzzleId' is distinct from c->>'puzzle_id' or (r ? 'submitted')<>(i=3)
      then raise exception 'unexpected receipt %',i; end if;
    r:=public.issue_community_draft_v1(fixture_owner,id,1,p,c,'QA Owner');
    if r ? 'submitted' or r->>'kind' is distinct from 'issued' then raise exception 'recovery'; end if;
    if (select count(*) from public.community_lineups where owner_id=fixture_owner and state='pending')
      <> (case when i=3 then 1 else 0 end) then raise exception 'incorrect submissions'; end if;
  end loop;
end;
$test$;
rollback;
