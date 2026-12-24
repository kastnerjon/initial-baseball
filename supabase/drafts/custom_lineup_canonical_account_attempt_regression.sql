-- Run together with the draft in an isolated BEGIN/ROLLBACK only.
do $test$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); owner uuid:=gen_random_uuid();
  p text:='custom-lineup-v2-'||gen_random_uuid()::text;
  p2 text:='custom-lineup-v2-'||gen_random_uuid()::text;
  p3 text:='custom-lineup-v2-'||gen_random_uuid()::text;
  old_id uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); v jsonb; selected uuid;
  x text:=repeat('a',64); y text:=repeat('b',64); z text:=repeat('c',64);
  clues jsonb:='{"schemaVersion":1,"hintLayout":[{"slot":1,"hintType":"main_decade","displayLabel":"Decade"},{"slot":2,"hintType":"teams","displayLabel":"Teams"},{"slot":3,"hintType":"position","displayLabel":"Position"},{"slot":4,"hintType":"stats","displayLabel":"Stats"}],"pitches":[{"pitchNumber":1,"canonicalPlayerId":"fixture-player-1","initials":"P1","hintValues":["2000s","Mets","SS","HR 123"]}]}';
begin
  if has_function_privilege('anon','public.select_custom_lineup_account_attempt(uuid,text,text,text)','EXECUTE')
    or has_function_privilege('authenticated','public.select_custom_lineup_account_attempt(uuid,text,text,text)','EXECUTE')
    or not has_function_privilege('service_role','public.select_custom_lineup_account_attempt(uuid,text,text,text)','EXECUTE')
    or not (select relrowsecurity from pg_class where oid='public.custom_nine_attempt_states'::regclass)
  then raise exception 'Custom canonical permissions incorrect'; end if;
  insert into auth.users(id) values(a),(b),(owner);
  insert into public.custom_nine_issued_challenges(puzzle_id,schema_version,ruleset_version,canonical_player_ids,clue_snapshot,issued_at,creator_account_id,display_title)
    select id,2,'points-v4','["fixture-player-1"]',clues,now(),owner,'Fixture Custom' from unnest(array[p,p2,p3]) id;
  if public.select_custom_lineup_account_attempt(owner,p,'initial',x) is distinct from '{"status":"creator"}'::jsonb
  then raise exception 'Creator admitted'; end if;
  v:=public.select_custom_lineup_account_attempt(a,p,'initial',x);
  if v->>'status'<>'ready' or v->>'browser_key_digest'<>x then raise exception 'Initial canonical selection failed'; end if;
  selected:=(v->>'attempt_id')::uuid;
  if public.select_custom_lineup_account_attempt(a,p,'initial',y) is distinct from v
  then raise exception 'Second device did not reuse canonical attempt'; end if;
  if public.select_custom_lineup_account_attempt(b,p,'initial',y)->>'status'<>'ready'
  then raise exception 'Other account blocked'; end if;
  -- A genuine guest can still start, but cannot later overwrite the canonical account scope.
  insert into public.custom_nine_attempt_states(challenge_id,browser_key_digest,attempt_id,revision,current_progression_token,terminal_at_bats,status)
    values(p,z,g,0,'guest','[]','active');
  begin
    update public.custom_nine_attempt_states set revision=1,current_progression_token='guest-next',
      result_account_bound=true,result_account_id=a,result_account_verified_revision=1 where attempt_id=g;
    raise exception 'Legacy guest binding bypassed canonical scope';
  exception when check_violation then null; end;
  begin
    insert into public.custom_nine_attempt_states(challenge_id,browser_key_digest,attempt_id,revision,current_progression_token,terminal_at_bats,status,result_account_bound,result_account_id,result_account_verified_revision)
    values(p,repeat('d',64),gen_random_uuid(),0,'legacy-start','[]','active',true,a,0);
    raise exception 'Old writer duplicated canonical attempt';
  exception when check_violation then null; end;
  begin
    update public.custom_nine_attempt_states set revision=1,current_progression_token='unverified' where attempt_id=selected;
    raise exception 'Unverified rollback writer tombstoned canonical attempt';
  exception when check_violation then null; end;
  update public.custom_nine_attempt_states set revision=1,current_progression_token='verified-next',result_account_verified_revision=1
    where attempt_id=selected;
  if not exists(select 1 from public.custom_nine_attempt_states where attempt_id=selected and revision=1 and canonical_account_attempt)
  then raise exception 'Verified CAS rejected'; end if;
  -- Existing single owner row is selected without changing signed token, revision or attempt ID.
  insert into public.custom_nine_attempt_states(challenge_id,browser_key_digest,attempt_id,revision,current_progression_token,terminal_at_bats,status,result_account_bound,result_account_id,result_account_verified_revision)
    values(p2,x,old_id,0,'legacy-initial','[]','active',true,a,0);
  update public.custom_nine_attempt_states set revision=1,current_progression_token='legacy-progress',result_account_verified_revision=1 where attempt_id=old_id;
  v:=public.select_custom_lineup_account_attempt(a,p2,'new-initial',y);
  if v->>'status'<>'ready' or (v->>'attempt_id')::uuid<>old_id or v->>'browser_key_digest'<>x
    or not exists(select 1 from public.custom_nine_attempt_states where attempt_id=old_id and revision=1 and current_progression_token='legacy-progress')
  then raise exception 'Legacy exact selection lost progress'; end if;
  -- Ambiguous historical rows are preserved, with no arbitrary canonical winner.
  insert into public.custom_nine_attempt_states(challenge_id,browser_key_digest,attempt_id,revision,current_progression_token,terminal_at_bats,status,result_account_bound,result_account_id,result_account_verified_revision)
    values(p3,x,gen_random_uuid(),0,'first-old','[]','active',true,a,0),(p3,y,gen_random_uuid(),0,'second-old','[]','active',true,a,0);
  if public.select_custom_lineup_account_attempt(a,p3,'new-initial',z) is distinct from '{"status":"ambiguous"}'::jsonb
    or (select count(*) from public.custom_nine_attempt_states where challenge_id=p3 and result_account_id=a and not canonical_account_attempt)<>2
  then raise exception 'Historical ambiguity silently resolved'; end if;
  delete from auth.users where id=a;
  if not exists(select 1 from public.custom_nine_attempt_states where attempt_id=selected and canonical_account_attempt
    and result_account_bound and result_account_id is null and result_account_verified_revision is null)
  then raise exception 'Account deletion failed to preserve tombstone'; end if;
end
$test$;
