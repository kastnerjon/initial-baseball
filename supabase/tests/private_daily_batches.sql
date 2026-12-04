-- Transactional lifecycle fixture. No network request or editorial mutation.
begin;
do $$
declare
  b uuid; t uuid; c jsonb; r jsonb; i integer; rejected boolean := false;
begin
  b := private.prepare_daily_batch((select jsonb_agg(jsonb_build_object(
    'puzzleDate','2099-01-01','editionKey','test-'||n,'editionNumber',n+1))
    from generate_series(1,15) n));
  assert jsonb_array_length(private.daily_batch_report(b)->'items')=15;
  assert private.daily_batch_report(b)->>'reviewDigest' is null;
  for i in 1..15 loop
    t := gen_random_uuid();
    update private.daily_batch_items set ticket_hash=sha256(uuid_send(t)),expires=now()-interval '1 second'
      where batch=b and position=i;
    assert public.claim_daily_batch_item(t) is null;
    update private.daily_batch_items set expires=clock_timestamp()+interval '1 minute' where batch=b and position=i;
    c := public.claim_daily_batch_item(t);
    assert c->>'lease' is not null and c->>'reviewed' is null;
    assert public.claim_daily_batch_item(t) is null;
    assert not public.finish_daily_batch_item((c->>'lease')::uuid,null,'unexpected',false);
    assert public.finish_daily_batch_item((c->>'lease')::uuid,jsonb_build_object('occurrenceId',gen_random_uuid()),null,false);
    assert not public.finish_daily_batch_item((c->>'lease')::uuid,null,null,true);
  end loop;
  r := private.daily_batch_report(b);
  begin
    perform private.approve_daily_schedule_and_issue(b,'wrong');
  exception when raise_exception then rejected := true;
  end;
  assert rejected;
  perform private.approve_daily_schedule_and_issue(b,r->>'reviewDigest');
  for i in 1..15 loop
    t := gen_random_uuid();
    update private.daily_batch_items set ticket_hash=sha256(uuid_send(t)),expires=clock_timestamp()+interval '1 minute'
      where batch=b and position=i;
    c := public.claim_daily_batch_item(t);
    assert not public.finish_daily_batch_item((c->>'lease')::uuid,null,'wrong',false);
    assert public.finish_daily_batch_item((c->>'lease')::uuid,null,'daily-ed-v1-'||(c->'reviewed'->>'occurrenceId'),false);
  end loop;
  assert (select count(*)=15 from private.daily_batch_items where batch=b and puzzle_id is not null);
end $$;
rollback;
