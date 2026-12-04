begin;
do $$
declare b uuid; t uuid; c jsonb; req jsonb; ids jsonb; selection jsonb; review jsonb;
  rec jsonb; rejected boolean; date_text text := '2099-12-29'; n integer := ('2099-12-29'::date-'2026-04-27'::date)+1;
begin
  select jsonb_agg('fixture-primary-'||i order by i) into ids from generate_series(1,9) i;
  select jsonb_agg(jsonb_build_object('slot',i,'canonicalPlayerId','fixture-primary-'||i,'source','manual') order by i)
    into selection from generate_series(1,9) i;
  req := jsonb_build_object('puzzleDate',date_text,'canonicalPlayerIds',ids,'schedule',true);
  rejected := false;
  begin
    perform private.prepare_primary_daily_batch(jsonb_build_array(
      jsonb_set(req,'{canonicalPlayerIds,0}','" fixture-primary-1 "'::jsonb)));
  exception when raise_exception then rejected:=true; end;
  assert rejected;
  -- All ECMAScript trim code points, independent of the database locale.
  for n in select unnest(array[9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279]) loop
    rejected := false;
    begin
      perform private.prepare_primary_daily_batch(jsonb_build_array(
        jsonb_set(req,'{canonicalPlayerIds,0}',to_jsonb(chr(n)||'fixture-primary-1'||chr(n)))));
    exception when raise_exception then rejected:=true; end;
    assert rejected;
  end loop;
  n := ('2099-12-29'::date-'2026-04-27'::date)+1;
  b := private.prepare_primary_daily_batch(jsonb_build_array(req));
  review := jsonb_build_object('recordId','daily-'||date_text||'-v1','puzzleDate',date_text,
    'puzzleNumber',n,'selections',selection);
  rec := jsonb_build_object('id','daily-'||date_text||'-v1','puzzle_date',date_text,
    'puzzle_number',n,'version',1,'revision',1,'status','scheduled','lineup_contract_version',1,
    'selections',selection,'created_at',clock_timestamp(),'updated_at',clock_timestamp(),
    'scheduled_at',clock_timestamp(),'created_by','chatops:assistant','updated_by','chatops:assistant','scheduled_by','chatops:assistant');
  t := gen_random_uuid();
  update private.daily_batch_items set ticket_hash=sha256(uuid_send(t)),expires=clock_timestamp()+interval '1 minute' where batch=b;
  c := public.claim_daily_batch_item(t);
  assert c->>'kind'='primary';
  assert not public.finish_primary_daily_schedule((c->>'lease')::uuid,rec);
  assert public.finish_daily_batch_item((c->>'lease')::uuid,review,null,false);
  assert not exists(select 1 from public.daily_editorial_puzzles where puzzle_date=date_text::date);
  rejected := false;
  begin perform private.approve_daily_schedule_and_issue(b,private.daily_batch_report(b)->>'reviewDigest');
  exception when raise_exception then rejected:=true; end;
  assert rejected;
  perform private.approve_primary_daily_schedule(b,private.daily_batch_report(b)->>'reviewDigest');
  t := gen_random_uuid();
  update private.daily_batch_items set ticket_hash=sha256(uuid_send(t)),expires=clock_timestamp()+interval '1 minute' where batch=b;
  c := public.claim_daily_batch_item(t);
  assert not public.finish_daily_batch_item((c->>'lease')::uuid,null,'daily-ed-v1-any',false);
  assert not public.finish_primary_daily_schedule(gen_random_uuid(),rec);
  rejected := false;
  begin perform public.finish_primary_daily_schedule((c->>'lease')::uuid,rec||jsonb_build_object('selections','[]'::jsonb));
  exception when raise_exception then rejected:=true; end;
  assert rejected;
  update private.daily_batch_items set lease_until=clock_timestamp()-interval '1 second' where batch=b;
  assert not public.finish_primary_daily_schedule((c->>'lease')::uuid,rec);
  update private.daily_batch_items set lease_until=clock_timestamp()+interval '1 minute' where batch=b;
  -- A different editor can claim the date between review and commit.
  insert into public.daily_editorial_puzzles select (jsonb_populate_record(null::public.daily_editorial_puzzles,
    rec||jsonb_build_object('created_by','other-editor','updated_by','other-editor','scheduled_by','other-editor'))).*;
  rejected := false;
  begin perform public.finish_primary_daily_schedule((c->>'lease')::uuid,rec);
  exception when raise_exception then rejected:=true; end;
  assert rejected;
  assert (select created_by='other-editor' from public.daily_editorial_puzzles where puzzle_date=date_text::date);
  delete from public.daily_editorial_puzzles where puzzle_date=date_text::date;
  assert public.finish_primary_daily_schedule((c->>'lease')::uuid,rec);
  assert not public.finish_primary_daily_schedule((c->>'lease')::uuid,rec);
  assert private.daily_batch_report(b)->'items'->0->>'verifiedPrimaryRecordId'='daily-'||date_text||'-v1';
  assert (select count(*)=1 from public.daily_editorial_puzzles where puzzle_date=date_text::date and status='scheduled' and selections=selection);
  assert not has_function_privilege('anon','public.finish_primary_daily_schedule(uuid,jsonb)','execute');
  assert not has_function_privilege('authenticated','public.finish_primary_daily_schedule(uuid,jsonb)','execute');
  assert not has_function_privilege('service_role','private.approve_primary_daily_schedule(uuid,text)','execute');
end $$;
rollback;
