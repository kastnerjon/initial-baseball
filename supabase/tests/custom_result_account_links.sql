-- Isolated QA, synthetic identities and scores; no fixture survives rollback.
begin;
do $test$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  aid uuid;
  cid text;
  digest text;
  mode integer;
  owner uuid;
  actual uuid;
  row_count integer;
  outrow record;
  first_owned text;
  deleted_active uuid;
  facts jsonb := '[{"pitchNumber":1,"initials":"P1","outcome":"HR","hintsRevealed":0,"wrongGuesses":0,"resolution":"correct"}]';
  summary jsonb := '{"points":4,"maximumPoints":4,"atBatsCompleted":1,"totalAtBats":1,"completed":true,"strikeouts":0}';
  clues jsonb := '{"schemaVersion":1,"hintLayout":[{"slot":1,"hintType":"main_decade","displayLabel":"Decade"},{"slot":2,"hintType":"teams","displayLabel":"Teams"},{"slot":3,"hintType":"position","displayLabel":"Position"},{"slot":4,"hintType":"stats","displayLabel":"Stats"}],"pitches":[{"pitchNumber":1,"canonicalPlayerId":"fixture-player-1","initials":"P1","hintValues":["2000s","Mets","SS","HR 123"]}]}';
begin
  if not (select relrowsecurity from pg_class where oid='public.custom_result_account_links'::regclass)
    or has_table_privilege('anon','public.custom_result_account_links','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','public.custom_result_account_links','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('service_role','public.custom_result_account_links','UPDATE,DELETE')
    or not has_table_privilege('service_role','public.custom_result_account_links','SELECT')
    or not has_table_privilege('service_role','public.custom_result_account_links','INSERT')
    or has_function_privilege('anon','public.link_new_custom_result_account()','EXECUTE')
    or has_function_privilege('authenticated','public.guard_custom_result_account_provenance()','EXECUTE')
  then raise exception 'Custom ownership privilege boundary'; end if;
  insert into auth.users(id) values(a),(b);
  for mode in 1..7 loop
    aid := gen_random_uuid();
    cid := 'custom-lineup-v2-' || gen_random_uuid()::text;
    digest := md5(cid) || md5(cid || '-browser');
    insert into public.custom_nine_issued_challenges(
      puzzle_id,schema_version,ruleset_version,canonical_player_ids,clue_snapshot,issued_at,creator_account_id
    ) values(cid,2,'points-v4','["fixture-player-1"]',clues,now(),
      case when mode in (5,7) then a else b end);
    owner := case when mode in (1,4,5,6) then a else null end;
    insert into public.custom_nine_attempt_states(
      challenge_id,browser_key_digest,attempt_id,revision,current_progression_token,
      terminal_at_bats,status,result_account_bound,result_account_id,result_account_verified_revision
    ) values(cid,digest,aid,0,'fixture-start','[]','active',owner is not null,owner,
      case when owner is not null then 0 else null end);
    if mode=6 then deleted_active := aid; continue; end if;
    if mode=1 then
      -- Existing marker adapter's UPDATE on a shared browser. Suppress the
      -- write under the row lock even with the old/default-off application.
      update public.custom_nine_attempt_states set creator_seen=true where attempt_id=aid;
      if found or exists(select 1 from public.custom_nine_attempt_states
        where attempt_id=aid and creator_seen) then raise exception 'Foreign creator marked active attempt'; end if;
    end if;
    if mode in (1,4,5) then
      begin
        update public.custom_nine_attempt_states set result_account_id=b where attempt_id=aid;
        raise exception 'Reassignment accepted';
      exception when check_violation then null; end;
    end if;
    if mode=2 then owner := b; end if;
    if mode=4 then
      -- Old/default-off application writes the same gameplay facts without
      -- account verification. Retire the association permanently, not the score.
      update public.custom_nine_attempt_states
      set revision=1,current_progression_token='fixture-final',terminal_at_bats=facts,
        status='completed',completed_at=now() where attempt_id=aid;
      owner := null;
    else
      update public.custom_nine_attempt_states
      set revision=1,current_progression_token='fixture-final',terminal_at_bats=facts,
        status='completed',completed_at=now(),result_account_bound=owner is not null,
        result_account_id=owner,result_account_verified_revision=case when owner is not null then 1 else null end
      where attempt_id=aid;
    end if;
    if mode=4 and not exists(select 1 from public.custom_nine_attempt_states
      where attempt_id=aid and result_account_bound and result_account_id is null
        and result_account_verified_revision is null) then raise exception 'Rollback provenance retained'; end if;
    if mode in (3,4) then
      begin
        update public.custom_nine_attempt_states
        set result_account_bound=true,result_account_id=b,result_account_verified_revision=revision
        where attempt_id=aid;
        raise exception 'Completed anonymous/tombstoned attempt claimed';
      exception when check_violation then null; end;
    end if;
    if mode=1 then
      update public.custom_nine_attempt_states set creator_seen=true where attempt_id=aid;
      if found or exists(select 1 from public.custom_nine_attempt_states
        where attempt_id=aid and creator_seen) then raise exception 'Foreign creator marked completed attempt'; end if;
    end if;
    if mode in (5,7) then
      update public.custom_nine_attempt_states set creator_seen=true where attempt_id=aid;
      if not found or not exists(select 1 from public.custom_nine_attempt_states
        where attempt_id=aid and creator_seen) then raise exception 'Own or unbound creator mark suppressed'; end if;
      begin
        perform * from public.admit_custom_lineup_v2_completed_attempt(cid,digest,summary,array[4::numeric]);
        raise exception 'Creator completion accepted';
      exception when invalid_parameter_value then null; end;
      if exists(select 1 from public.custom_result_account_links where submission_id=aid::text)
        then raise exception 'Creator linked'; end if;
      continue;
    end if;
    if mode=1 then
      begin
        perform * from public.admit_custom_lineup_v2_completed_attempt(cid,digest,summary,array[4::numeric]);
        raise exception 'synthetic rollback' using errcode='P0002';
      exception when no_data_found then null; end;
      if exists(select 1 from public.custom_result_account_links where submission_id=aid::text)
        or exists(select 1 from public.custom_nine_completed_results where submission_id=aid::text)
        then raise exception 'Link/result survived transaction rollback'; end if;
      first_owned := aid::text;
    end if;
    select * into outrow from public.admit_custom_lineup_v2_completed_attempt(cid,digest,summary,array[4::numeric]);
    if outrow.submission_id <> aid::text or not outrow.created then raise exception 'Wrong admission'; end if;
    select count(*),max(account_id::text)::uuid into row_count,actual from public.custom_result_account_links
      where submission_id=aid::text;
    if actual is distinct from owner or row_count <> (case when owner is null then 0 else 1 end)
      then raise exception 'Wrong ownership mode %',mode; end if;
    select * into outrow from public.admit_custom_lineup_v2_completed_attempt(cid,digest,summary,array[4::numeric]);
    if outrow.created then raise exception 'Retry recreated completion'; end if;
    if (select count(*) from public.custom_result_account_links where submission_id=aid::text) <> row_count
      then raise exception 'Retry changed links'; end if;
  end loop;
  delete from auth.users where id=a;
  if exists(select 1 from public.custom_result_account_links where submission_id=first_owned)
    or not exists(select 1 from public.custom_nine_completed_results where submission_id=first_owned)
    or not exists(select 1 from public.custom_nine_attempt_states
      where attempt_id=deleted_active and result_account_bound and result_account_id is null
        and result_account_verified_revision is null)
    or not exists(select 1 from public.custom_result_account_links where account_id=b)
  then raise exception 'Account deletion did not preserve score facts and isolation'; end if;
  begin
    update public.custom_nine_attempt_states set result_account_id=b,
      result_account_verified_revision=1,revision=1 where attempt_id=deleted_active;
    raise exception 'Deleted account attempt reclaimed';
  exception when check_violation then null; end;
end;
$test$;
rollback;
