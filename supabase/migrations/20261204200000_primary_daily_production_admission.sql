-- Production primary-only admission; no flags or credentials enabled by SQL.
-- The production handler must not consume or prepare a secondary ticket.
create function public.claim_primary_daily_batch_item(p_ticket uuid) returns jsonb
language sql security definer set search_path = pg_catalog as $$
  update private.daily_batch_items set ticket_hash=null,expires=null,lease=gen_random_uuid(),
    lease_until=clock_timestamp()+interval '3 minutes'
  where kind='primary' and ticket_hash=sha256(uuid_send(p_ticket)) and expires>clock_timestamp()
    and lease is null and puzzle_id is null and primary_record_id is null
    and (reviewed is null or approved_at is not null)
  returning jsonb_build_object('kind',kind,'lease',lease,'requested',requested,'reviewed',reviewed)
$$;

-- Fixed production origin; existing trusted operator remains the only dispatcher.
-- Never accept a caller-specified URL or a secondary batch.
create function private.dispatch_primary_daily_batch_production(p_batch uuid) returns integer
language plpgsql set search_path = pg_catalog as $$
begin
  if not exists(select 1 from private.daily_batch_items where batch=p_batch and kind='primary')
    or exists(select 1 from private.daily_batch_items where batch=p_batch and kind<>'primary')
    then raise exception 'Primary batch required'; end if;
  return private.dispatch_daily_batch(p_batch,'https://initial-baseball-web.vercel.app');
end $$;
revoke all on function public.claim_primary_daily_batch_item(uuid),
  private.dispatch_primary_daily_batch_production(uuid) from public,anon,authenticated,service_role;
grant execute on function public.claim_primary_daily_batch_item(uuid) to service_role;
