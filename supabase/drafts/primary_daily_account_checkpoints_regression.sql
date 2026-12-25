-- Disposable synthetic fixture. Wrap draft and fixture in one BEGIN/ROLLBACK.
do $test$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); attempt uuid:=gen_random_uuid();
  competitor uuid:=gen_random_uuid(); legacy uuid:=gen_random_uuid(); aged uuid:=gen_random_uuid(); expired uuid:=gen_random_uuid();
  d date:=(clock_timestamp() at time zone 'America/Los_Angeles')::date;
  pid text:='daily-'||d::text||'-editorial-'||left(md5(gen_random_uuid()::text),8);
  legacy_pid text:='daily-'||d::text||'-editorial-'||left(md5(gen_random_uuid()::text),8);
  ts timestamptz:=clock_timestamp(); dg text:=repeat('a',64);
  past date:=d-32; past_start timestamptz:=ts-interval '744 hours';
  past_pid text:='daily-'||past::text||'-editorial-'||left(md5(gen_random_uuid()::text),8);
  expired_pid text:='daily-'||past::text||'-editorial-'||left(md5(gen_random_uuid()::text),8);
  prefix text:='primary-daily-signed-attempt-v1.';
  old_token text; next_token text; i integer; response jsonb;
  facts jsonb:='[]'; rows jsonb:='[]'; result jsonb; sid text:='primary-signed-'||attempt::text;
begin
  if not (select relrowsecurity from pg_class where oid='public.primary_daily_account_checkpoints'::regclass)
    or has_table_privilege('anon','public.primary_daily_account_checkpoints','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','public.primary_daily_account_checkpoints','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('service_role','public.primary_daily_account_checkpoints','INSERT,UPDATE,DELETE')
    or not has_table_privilege('service_role','public.primary_daily_account_checkpoints','SELECT')
    or has_function_privilege('anon','public.advance_primary_daily_account_checkpoint(uuid,text,date,text,uuid,timestamptz,integer,text,text,jsonb,text)','EXECUTE')
    or has_function_privilege('authenticated','public.advance_primary_daily_account_checkpoint(uuid,text,date,text,uuid,timestamptz,integer,text,text,jsonb,text)','EXECUTE')
    or not has_function_privilege('service_role','public.advance_primary_daily_account_checkpoint(uuid,text,date,text,uuid,timestamptz,integer,text,text,jsonb,text)','EXECUTE')
  then raise exception 'Checkpoint permissions incorrect'; end if;
  insert into auth.users(id) values(a),(b);
  update public.primary_daily_signed_policy set cutover_date=d where singleton;
  old_token:=prefix||'first.signature';
  response:=public.advance_primary_daily_account_checkpoint(a,pid,d,'ranked',attempt,ts,0,null,old_token,null,null);
  if response is distinct from '{"status":"committed","revision":1}'::jsonb then raise exception 'First admission failed'; end if;
  if public.advance_primary_daily_account_checkpoint(a,pid,d,'ranked',competitor,ts,0,null,prefix||'competing.signature',null,null)
    is distinct from '{"status":"conflict"}'::jsonb then raise exception 'Competing start accepted'; end if;
  if public.advance_primary_daily_account_checkpoint(b,pid,d,'ranked',attempt,ts,1,old_token,prefix||'foreign.signature',null,null)
    is distinct from '{"status":"conflict"}'::jsonb then raise exception 'Foreign advance accepted'; end if;
  if public.advance_primary_daily_account_checkpoint(a,pid,d,'ranked',attempt,ts,1,prefix||'wrong.signature',prefix||'next.signature',null,null)
    is distinct from '{"status":"conflict"}'::jsonb then raise exception 'Wrong predecessor accepted'; end if;

  for i in 1..9 loop
    facts:=facts||jsonb_build_array(jsonb_build_object('pitchNumber',i,'initials','HP','outcome','K',
      'hintsRevealed',0,'wrongGuesses',0,'resolution','give_up'));
    rows:=rows||jsonb_build_array(jsonb_build_object('attempt_id',sid,'schema_version',1,'puzzle_id',pid,'puzzle_date',d::text,
      'puzzle_number',1,'ruleset_version','points-v4','pitch_number',i,'initials','HP','outcome','K','hints_revealed',0,
      'wrong_guesses',0,'resolution','give_up','awarded_points',0));
  end loop;
  result:=jsonb_build_object('submission_id',sid,'schema_version',1,'puzzle_id',pid,'puzzle_date',d::text,'puzzle_number',1,
    'ruleset_version','points-v4','completed_at_bats',facts,'summary',jsonb_build_object('points',0,'maximumPoints',36,
    'atBatsCompleted',9,'totalAtBats',9,'completed',true,'strikeouts',9));
  begin
    perform public.commit_primary_daily_signed_completion(attempt,ts,dg,a,'ranked',result,rows);
    raise exception 'Premature terminal receipt accepted';
  exception when check_violation then null; end;
  for i in 1..8 loop
    next_token:=prefix||'step'||i::text||'.signature';
    response:=public.advance_primary_daily_account_checkpoint(a,pid,d,'ranked',attempt,ts,i,old_token,next_token,
      case when i=8 then facts else null end,case when i=8 then dg else null end);
    if response is distinct from jsonb_build_object('status','committed','revision',i+1)
      then raise exception 'CAS failed at %',i; end if;
    if public.advance_primary_daily_account_checkpoint(a,pid,d,'ranked',attempt,ts,i,old_token,prefix||'stale.signature',null,null)
      is distinct from '{"status":"conflict"}'::jsonb then raise exception 'Stale CAS accepted at %',i; end if;
    old_token:=next_token;
  end loop;
  if public.advance_primary_daily_account_checkpoint(a,pid,d,'ranked',attempt,ts,9,old_token,prefix||'after.signature',null,null)
    is distinct from '{"status":"conflict"}'::jsonb then raise exception 'Terminal checkpoint overwritten'; end if;
  begin
    perform public.commit_primary_daily_signed_completion(attempt,ts,repeat('b',64),a,'ranked',result,rows);
    raise exception 'Wrong terminal browser accepted';
  exception when check_violation then null; end;
  -- A fully valid alternative transcript for the same terminal attempt.
  begin
    perform public.commit_primary_daily_signed_completion(attempt,ts,dg,a,'ranked',
      jsonb_set(result,'{completed_at_bats,0,hintsRevealed}','1'),
      jsonb_set(rows,'{0,hints_revealed}','1'));
    raise exception 'Alternative terminal history accepted';
  exception when check_violation then null; end;
  -- Different attempt ID, same account/edition/purpose; legacy writer cannot bypass.
  begin
    perform public.commit_primary_daily_signed_completion(competitor,ts,dg,a,'ranked',
      jsonb_set(result,'{submission_id}',to_jsonb('primary-signed-'||competitor::text)),
      (select jsonb_agg(jsonb_set(x,'{attempt_id}',to_jsonb('primary-signed-'||competitor::text)) order by ord)
        from jsonb_array_elements(rows) with ordinality t(x,ord)));
    raise exception 'Alternate attempt receipt accepted';
  exception when check_violation then null; end;
  if public.commit_primary_daily_signed_completion(attempt,ts,dg,a,'ranked',result,rows)
    is distinct from '{"status":"created","eligible":true}'::jsonb then raise exception 'Canonical receipt failed'; end if;
  if public.commit_primary_daily_signed_completion(attempt,ts,dg,a,'ranked',result,rows)
    is distinct from '{"status":"existing","eligible":true}'::jsonb then raise exception 'Receipt retry failed'; end if;
  if (select count(*) from public.daily_completed_results where submission_id=sid)<>1
    or (select count(*) from public.daily_at_bat_results where attempt_id=sid)<>9
  then raise exception 'Canonical population mismatch'; end if;

  -- A historical signed account receipt without a checkpoint remains valid;
  -- it prevents a newly introduced canonical start for that exact purpose.
  sid:='primary-signed-'||legacy::text;
  result:=jsonb_set(jsonb_set(result,'{submission_id}',to_jsonb(sid)),'{puzzle_id}',to_jsonb(legacy_pid));
  rows:=(select jsonb_agg(jsonb_set(jsonb_set(x,'{attempt_id}',to_jsonb(sid)),'{puzzle_id}',to_jsonb(legacy_pid)) order by ord)
    from jsonb_array_elements(rows) with ordinality t(x,ord));
  if public.commit_primary_daily_signed_completion(legacy,ts,dg,b,'ranked',result,rows)
    is distinct from '{"status":"created","eligible":true}'::jsonb then raise exception 'Legacy receipt blocked'; end if;
  if public.advance_primary_daily_account_checkpoint(b,legacy_pid,d,'ranked',competitor,ts,0,null,prefix||'late.signature',null,null)
    is distinct from '{"status":"completed"}'::jsonb then raise exception 'Existing receipt overwritten'; end if;
  -- Time-shifted synthetic fixtures model an expired active attempt and a
  -- terminal checkpoint accepted before the deadline, whose ACK was lost.
  update public.primary_daily_signed_policy set cutover_date=past where singleton;
  insert into public.primary_daily_account_checkpoints(attempt_id,account_id,puzzle_id,puzzle_date,purpose,
    started_at,revision,progression_token,updated_at)
    values(expired,a,expired_pid,past,'ranked',past_start,1,prefix||'agedactive.signature',past_start);
  if public.advance_primary_daily_account_checkpoint(a,expired_pid,past,'ranked',expired,past_start,1,
    prefix||'agedactive.signature',prefix||'lateadvance.signature',null,null)
    is distinct from '{"status":"expired"}'::jsonb then raise exception 'Expired attempt advanced'; end if;
  if public.advance_primary_daily_account_checkpoint(a,expired_pid,past,'ranked',competitor,ts,0,null,
    prefix||'restart.signature',null,null)
    is distinct from '{"status":"conflict"}'::jsonb then raise exception 'Expired scope restarted'; end if;
  sid:='primary-signed-'||aged::text;
  result:=jsonb_set(jsonb_set(jsonb_set(result,'{submission_id}',to_jsonb(sid)),
    '{puzzle_id}',to_jsonb(past_pid)),'{puzzle_date}',to_jsonb(past::text));
  rows:=(select jsonb_agg(jsonb_set(jsonb_set(jsonb_set(x,'{attempt_id}',to_jsonb(sid)),
    '{puzzle_id}',to_jsonb(past_pid)),'{puzzle_date}',to_jsonb(past::text)) order by ord)
    from jsonb_array_elements(rows) with ordinality t(x,ord));
  -- Old uncheckpointed admission still forbidden.
  begin
    perform public.commit_primary_daily_signed_completion(aged,past_start,dg,a,'ranked',result,rows);
    raise exception 'Expired uncheckpointed receipt accepted';
  exception when invalid_parameter_value then null; end;
  insert into public.primary_daily_account_checkpoints(attempt_id,account_id,puzzle_id,puzzle_date,purpose,
    started_at,revision,progression_token,terminal_at_bats,terminal_browser_digest,updated_at)
    values(aged,a,past_pid,past,'ranked',past_start,9,prefix||'agedterminal.signature',facts,dg,past_start+interval '1 hour');
  begin
    perform public.commit_primary_daily_signed_completion(aged,past_start,repeat('b',64),a,'ranked',result,rows);
    raise exception 'Wrong expired terminal digest accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.commit_primary_daily_signed_completion(aged,past_start,dg,b,'ranked',result,rows);
    raise exception 'Foreign expired terminal accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.commit_primary_daily_signed_completion(aged,past_start,dg,a,'ranked',
      jsonb_set(result,'{completed_at_bats,0,hintsRevealed}','1'),
      jsonb_set(rows,'{0,hints_revealed}','1'));
    raise exception 'Alternate expired terminal accepted';
  exception when invalid_parameter_value then null; end;
  if public.commit_primary_daily_signed_completion(aged,past_start,dg,a,'ranked',result,rows)
    is distinct from '{"status":"created","eligible":true}'::jsonb then raise exception 'Accepted terminal receipt lost to age'; end if;
  if public.commit_primary_daily_signed_completion(aged,past_start,dg,a,'ranked',result,rows)
    is distinct from '{"status":"existing","eligible":true}'::jsonb then raise exception 'Aged receipt retry failed'; end if;
  if (select count(*) from public.daily_completed_results where submission_id=sid)<>1
    or (select count(*) from public.daily_at_bat_results where attempt_id=sid)<>9
  then raise exception 'Aged terminal population mismatch'; end if;
  delete from auth.users where id=a;
  if not exists(select 1 from public.primary_daily_account_checkpoints where attempt_id=attempt and account_id is null)
  then raise exception 'Checkpoint deletion provenance lost'; end if;
  if public.advance_primary_daily_account_checkpoint(b,pid,d,'ranked',attempt,ts,9,old_token,prefix||'reclaim.signature',null,null)
    is distinct from '{"status":"conflict"}'::jsonb then raise exception 'Tombstoned owner reclaimed'; end if;
end
$test$;
