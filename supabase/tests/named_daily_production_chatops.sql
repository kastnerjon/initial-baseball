begin;
do $test$
declare batch_id uuid; ticket uuid:=gen_random_uuid(); claim jsonb;
  revision_preview jsonb:='{"action":"schedule"}'; rejected boolean:=false; digest text;
begin
  batch_id := private.prepare_named_daily_command('{"namedAction":"schedule","expectedRevision":2}');
  begin perform private.approve_named_daily_command(batch_id,'not-reviewed');
  exception when raise_exception then rejected:=true; end;
  assert rejected;
  update private.daily_batch_items set ticket_hash=sha256(uuid_send(ticket)),expires=clock_timestamp()+interval '1 minute'
    where batch=batch_id;
  assert public.claim_primary_daily_batch_item(ticket) is null;
  assert public.claim_daily_batch_item(ticket) is null;
  claim := public.claim_named_daily_command(ticket);
  assert claim->'reviewed'='null'::jsonb;
  assert public.claim_named_daily_command(ticket) is null;
  assert not public.finish_named_daily_command((claim->>'lease')::uuid,null,'{"status":"scheduled"}');
  assert public.finish_named_daily_command((claim->>'lease')::uuid,revision_preview,null);
  assert not private.dispatch_named_daily_command_production(batch_id);
  digest := private.read_named_daily_command(batch_id)->>'reviewDigest';
  perform private.approve_named_daily_command(batch_id,digest);
  update private.daily_batch_items set approval_digest='changed' where batch=batch_id;
  assert not private.dispatch_named_daily_command_production(batch_id);
  update private.daily_batch_items set approval_digest=digest where batch=batch_id;
  assert private.dispatch_named_daily_command_production(batch_id);
  assert not private.dispatch_named_daily_command_production(batch_id);
  update private.daily_batch_items set ticket_hash=sha256(uuid_send(ticket)) where batch=batch_id;
  claim := public.claim_named_daily_command(ticket);
  assert claim->'reviewed'=revision_preview;
  assert public.finish_named_daily_command((claim->>'lease')::uuid,null,'{"status":"scheduled"}');
  assert not private.dispatch_named_daily_command_production(batch_id);
  assert private.read_named_daily_command(batch_id)->'result'='{"status":"scheduled"}'::jsonb;
  assert not has_function_privilege('anon','public.claim_named_daily_command(uuid)','execute');
  assert not has_function_privilege('service_role','private.approve_named_daily_command(uuid,text)','execute');
end $test$;
rollback;
