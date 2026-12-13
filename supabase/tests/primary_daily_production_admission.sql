begin;
do $$
declare b uuid; s uuid; t uuid; c jsonb; ids jsonb; rejected boolean := false;
begin
  select jsonb_agg('primary-fixture-'||i order by i) into ids from generate_series(1,9) i;
  b := private.prepare_primary_daily_batch(jsonb_build_array(jsonb_build_object(
    'puzzleDate','2099-12-30','canonicalPlayerIds',ids,'schedule',true)));
  s := private.prepare_daily_batch(jsonb_build_array(jsonb_build_object(
    'puzzleDate','2099-12-30','editionKey','fixture','editionNumber',2)));
  t := gen_random_uuid();
  update private.daily_batch_items set ticket_hash=sha256(uuid_send(t)),expires=clock_timestamp()+interval '1 minute' where batch=s;
  assert public.claim_primary_daily_batch_item(t) is null;
  assert (select ticket_hash=sha256(uuid_send(t)) and lease is null from private.daily_batch_items where batch=s);
  c := public.claim_daily_batch_item(t);
  assert c->>'kind'='secondary';
  t := gen_random_uuid();
  update private.daily_batch_items set ticket_hash=sha256(uuid_send(t)),expires=clock_timestamp()-interval '1 minute' where batch=b;
  assert public.claim_primary_daily_batch_item(t) is null;
  update private.daily_batch_items set expires=clock_timestamp()+interval '1 minute' where batch=b;
  c := public.claim_primary_daily_batch_item(t);
  assert c->>'kind'='primary' and c->'requested'->'canonicalPlayerIds'=ids;
  assert public.claim_primary_daily_batch_item(t) is null;
  assert not public.finish_primary_daily_schedule((c->>'lease')::uuid,'{}'::jsonb);
  begin perform private.dispatch_primary_daily_batch_production(s);
  exception when raise_exception then rejected:=true; end;
  assert rejected;
  assert not has_function_privilege('anon','public.claim_primary_daily_batch_item(uuid)','execute');
  assert not has_function_privilege('authenticated','public.claim_primary_daily_batch_item(uuid)','execute');
  assert has_function_privilege('service_role','public.claim_primary_daily_batch_item(uuid)','execute');
  assert not has_function_privilege('service_role','private.dispatch_primary_daily_batch_production(uuid)','execute');
end $$;
rollback;
