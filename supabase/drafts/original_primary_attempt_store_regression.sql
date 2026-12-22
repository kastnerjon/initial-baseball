-- Run only in an isolated test transaction after loading the WIP schema.
-- Caller owns BEGIN/ROLLBACK. Synthetic Auth rows, no persistent fixture changes.
do $test$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
  d date:=(clock_timestamp() at time zone 'America/Los_Angeles')::date;
  n integer; pid text; cohort jsonb;
  state jsonb; retried jsonb; aid uuid; digest text; sid text;
  mode integer; i integer; owner_id uuid; token text; next_token text;
  facts jsonb; rows jsonb; fact jsonb; summary jsonb; completion jsonb;
  signed_id text; guest_id text; deleted_attempt uuid;
  invalid_id text:='original-primary-'||gen_random_uuid()::text;
begin
  if not (select relrowsecurity from pg_class where oid='public.original_primary_attempt_states'::regclass)
    or not (select relrowsecurity from pg_class where oid='public.daily_result_account_links'::regclass)
    or has_table_privilege('anon','public.original_primary_attempt_states','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','public.original_primary_attempt_states','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('anon','public.daily_result_account_links','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','public.daily_result_account_links','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('service_role','public.daily_result_account_links','UPDATE,DELETE')
    or not has_table_privilege('service_role','public.daily_result_account_links','INSERT')
    or has_function_privilege('anon','public.original_primary_attempt_operation(text,text,date,integer,text,uuid,uuid,bigint,text,text,jsonb,jsonb,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.original_primary_attempt_operation(text,text,date,integer,text,uuid,uuid,bigint,text,text,jsonb,jsonb,jsonb)','EXECUTE')
    or not has_function_privilege('service_role','public.original_primary_attempt_operation(text,text,date,integer,text,uuid,uuid,bigint,text,text,jsonb,jsonb,jsonb)','EXECUTE')
  then raise exception 'Original Primary privilege boundary failed'; end if;

  cohort:=public.read_authoritative_original_primary(d);
  n:=(cohort->'editorial'->>'puzzle_number')::integer;
  pid:=coalesce(cohort->'editorial'->'prepared_snapshot'->>'puzzleId',cohort->'receipt'->>'puzzle_id');
  if pid is null or n is null then raise exception 'No released frozen QA fixture'; end if;
  insert into auth.users(id) values(a),(b);
  begin
    perform public.original_primary_attempt_frozen_digest(d,pid||'wrong',n);
    raise exception 'Wrong frozen ID accepted';
  exception when invalid_parameter_value then null; end;
  begin
    insert into public.daily_at_bat_results(attempt_id,schema_version,puzzle_id,puzzle_date,puzzle_number,ruleset_version,
      pitch_number,initials,outcome,hints_revealed,wrong_guesses,resolution,awarded_points)
      values(invalid_id,1,pid,d,n,'points-v4',1,'P1','K',0,0,'give_up',0);
    raise exception 'Unreserved at-bat accepted';
  exception when check_violation then null; end;
  begin
    insert into public.daily_completed_results(submission_id,schema_version,puzzle_id,puzzle_date,puzzle_number,
      ruleset_version,completed_at_bats,summary)
      values(invalid_id,1,pid,d,n,'points-v4','[]','{"points":0}');
    raise exception 'Unreserved completion accepted';
  exception when check_violation then null; end;

  -- Signed-in game, guest game, and account-deletion tombstone.
  for mode in 1..3 loop
    digest:=md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text);
    owner_id:=case when mode=2 then null else a end;
    state:=public.original_primary_attempt_operation('reserve',pid,d,n,digest,owner_id);
    aid:=(state->>'attempt_id')::uuid; sid:='original-primary-'||aid::text;
    if state->>'account_id' is not null or state->>'account_bound'<>'false' then raise exception 'Reservation bound account'; end if;
    token:='original-primary-attempt-proof-v1.fixture-start';
    state:=public.original_primary_attempt_operation('initialize',pid,d,n,digest,owner_id,aid,null,null,token);
    if state->>'account_id' is not null or state->>'account_bound'<>'false' then raise exception 'Initialization bound account'; end if;
    facts:='[]'; rows:='[]';
    for i in 1..9 loop
      fact:=jsonb_build_object('pitchNumber',i,'initials','P'||i,'outcome','K','hintsRevealed',0,'wrongGuesses',0,'resolution','give_up');
      facts:=facts||jsonb_build_array(fact);
      rows:=rows||jsonb_build_array(jsonb_build_object('attempt_id',sid,'schema_version',1,'puzzle_id',pid,'puzzle_date',d::text,
        'puzzle_number',n,'ruleset_version','points-v4','pitch_number',i,'initials','P'||i,'outcome','K','hints_revealed',0,
        'wrong_guesses',0,'resolution','give_up','awarded_points',0));
      next_token:='original-primary-attempt-proof-v1.fixture-'||i;
      completion:=null;
      if i=9 then
        summary:=jsonb_build_object('points',0,'maximumPoints',36,'atBatsCompleted',9,'totalAtBats',9,'completed',true,'strikeouts',9);
        completion:=jsonb_build_object('submission_id',sid,'schema_version',1,'puzzle_id',pid,'puzzle_date',d::text,
          'puzzle_number',n,'ruleset_version','points-v4','completed_at_bats',facts,'summary',summary);
        -- Bad final payload must roll back the attempted CAS and all result writes.
        begin
          perform public.original_primary_attempt_operation('advance',pid,d,n,digest,owner_id,aid,i-1,token,next_token,
            facts,rows,jsonb_set(completion,'{summary,points}','1'));
          raise exception 'Invalid final envelope accepted';
        exception when invalid_parameter_value then null; end;
        if (select revision from public.original_primary_attempt_states where attempt_id=aid)<>8
          or exists(select 1 from public.daily_completed_results where submission_id=sid)
          or exists(select 1 from public.daily_result_account_links where submission_id=sid)
          or (select count(*) from public.daily_at_bat_results where attempt_id=sid)<>8 then
          raise exception 'Failed completion left partial writes';
        end if;
      end if;
      state:=public.original_primary_attempt_operation('advance',pid,d,n,digest,owner_id,aid,i-1,token,next_token,facts,rows,completion);
      if state->>'revision' is distinct from i::text or state->>'account_id' is distinct from owner_id::text then
        raise exception 'Unexpected transition winner';
      end if;
      if i=1 and owner_id is not null then
        begin
          perform public.original_primary_attempt_operation('read',pid,d,n,digest,b);
          raise exception 'Foreign account read accepted';
        exception when invalid_parameter_value then null; end;
        begin
          perform public.original_primary_attempt_operation('read',pid,d,n,digest,null);
          raise exception 'Signed-out read accepted';
        exception when invalid_parameter_value then null; end;
      end if;
      if mode=3 then deleted_attempt:=aid; exit; end if;
      if i=9 then
        retried:=public.original_primary_attempt_operation('advance',pid,d,n,digest,
          case when mode=2 then b else owner_id end,aid,i-1,token,next_token,facts,rows,completion);
        if retried is distinct from state then raise exception 'Retry mutated winner'; end if;
      end if;
      token:=next_token;
    end loop;
    if mode=3 then continue; end if;
    if (select count(*) from public.daily_completed_results where submission_id=sid)<>1
      or (select count(*) from public.daily_at_bat_results where attempt_id=sid)<>9
      or (select account_id from public.daily_result_account_links where submission_id=sid) is distinct from owner_id
      or (select count(*) from public.daily_result_account_links where submission_id=sid)<>(case when mode=1 then 1 else 0 end)
    then raise exception 'Atomic final ownership mismatch'; end if;
    if not exists(select 1 from public.daily_nine_leaderboard_v2(pid,d,n,'points-v4',sid,d)
        where is_own_entry and display_name='Anonymous' and points=0 and not has_stored_name)
      then raise exception 'Signed Primary completion excluded from existing automatic ranking'; end if;
    if exists(select 1 from public.daily_nine_leaderboard_v2(pid,d,n,'points-v4',sid,d+1)
        where is_own_entry) then raise exception 'Original Primary cutover bypassed'; end if;
    if mode=1 then signed_id:=sid; else guest_id:=sid; end if;
  end loop;
  delete from auth.users where id=a;
  if exists(select 1 from public.daily_result_account_links where submission_id=signed_id)
    or not exists(select 1 from public.daily_completed_results where submission_id=signed_id)
    or not exists(select 1 from public.daily_completed_results where submission_id=guest_id)
    or not exists(select 1 from public.original_primary_attempt_states where attempt_id=deleted_attempt and account_bound and account_id is null and verified_revision is null)
  then raise exception 'Account deletion changed immutable scores or lost tombstone'; end if;
end
$test$;
