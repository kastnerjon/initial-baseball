-- Private operator commands for named Daily editions. Tickets carry no roster
-- or credential. Existing primary and legacy QA batch contracts stay intact.
alter table private.daily_batch_items add column named_result jsonb;

create function private.prepare_named_daily_command(p_command jsonb) returns uuid
language plpgsql set search_path = pg_catalog as $$
declare id uuid := gen_random_uuid();
begin
  if jsonb_typeof(p_command) is distinct from 'object'
    or octet_length(p_command::text)>8192
    or coalesce(p_command->>'namedAction','') not in ('create','revise','schedule','issue')
    then raise exception 'Invalid named Daily command'; end if;
  insert into private.daily_batch_items(batch,position,kind,requested) values(id,1,'secondary',p_command);
  return id;
end $$;

create function private.read_named_daily_command(p_batch uuid) returns jsonb
language sql stable set search_path = pg_catalog as $$
  select jsonb_build_object('review',reviewed,'result',named_result,'needsAttention',needs_attention,
    'approvalAt',approved_at,'retryAfter',coalesce(lease_until,expires),
    'reviewDigest',encode(sha256(convert_to(jsonb_build_array(requested,reviewed)::text,'UTF8')),'hex'))
  from private.daily_batch_items where batch=p_batch and kind='secondary' and requested ? 'namedAction'
$$;

create function private.approve_named_daily_command(p_batch uuid,p_digest text) returns void
language plpgsql set search_path = pg_catalog as $$
begin
  update private.daily_batch_items set approved_at=clock_timestamp(),approval_digest=p_digest
    where batch=p_batch and kind='secondary' and requested ? 'namedAction' and named_result is null
      and approved_at is null and reviewed is not null and lease is null
      and p_digest=encode(sha256(convert_to(jsonb_build_array(requested,reviewed)::text,'UTF8')),'hex');
  if not found then raise exception 'Exact named Daily review required'; end if;
end $$;

create function private.dispatch_named_daily_command_production(p_batch uuid) returns boolean
language plpgsql set search_path = pg_catalog as $$
declare ticket uuid := gen_random_uuid();
begin
  update private.daily_batch_items set ticket_hash=sha256(uuid_send(ticket)),
    expires=clock_timestamp()+interval '2 minutes',lease=null,lease_until=null
    where batch=p_batch and kind='secondary' and requested ? 'namedAction' and named_result is null
      and (reviewed is null or (approved_at is not null and
        approval_digest=encode(sha256(convert_to(jsonb_build_array(requested,reviewed)::text,'UTF8')),'hex')))
      and coalesce(lease_until,'-infinity')<=clock_timestamp()
      and coalesce(expires,'-infinity')<=clock_timestamp();
  if not found then return false; end if;
  perform net.http_post(url:='https://initial-baseball-web.vercel.app/admin/daily/editions/batch',
    body:=jsonb_build_object('ticket',ticket),timeout_milliseconds:=30000);
  return true;
end $$;

-- A disabled named worker or a stale ticket must never select the legacy
-- review/issue state machine, including on the isolated shared QA route.
create or replace function public.claim_daily_batch_item(p_ticket uuid) returns jsonb
language sql security definer set search_path = pg_catalog as $$
  update private.daily_batch_items set ticket_hash=null,expires=null,lease=gen_random_uuid(),
    lease_until=clock_timestamp()+interval '3 minutes'
  where ticket_hash=sha256(uuid_send(p_ticket)) and expires>clock_timestamp()
    and lease is null and puzzle_id is null and primary_record_id is null
    and not (requested ? 'namedAction') and (reviewed is null or approved_at is not null)
  returning jsonb_build_object('kind',kind,'lease',lease,'requested',requested,'reviewed',reviewed)
$$;

create function public.claim_named_daily_command(p_ticket uuid) returns jsonb
language sql security definer set search_path = pg_catalog as $$
  update private.daily_batch_items set ticket_hash=null,expires=null,lease=gen_random_uuid(),
    lease_until=clock_timestamp()+interval '3 minutes'
  where kind='secondary' and requested ? 'namedAction' and named_result is null
    and ticket_hash=sha256(uuid_send(p_ticket)) and expires>clock_timestamp() and lease is null
    and (reviewed is null or (approved_at is not null and
      approval_digest=encode(sha256(convert_to(jsonb_build_array(requested,reviewed)::text,'UTF8')),'hex')))
  returning jsonb_build_object('lease',lease,'requested',requested,'reviewed',reviewed)
$$;

create function public.finish_named_daily_command(p_lease uuid,p_review jsonb,p_result jsonb) returns boolean
language plpgsql security definer set search_path = pg_catalog as $$
begin
  update private.daily_batch_items set lease=null,lease_until=null,reviewed=coalesce(reviewed,p_review),
    named_result=p_result,needs_attention=p_review is null and p_result is null
    where lease=p_lease and lease_until>clock_timestamp() and kind='secondary' and requested ? 'namedAction'
      and named_result is null and (
        (p_review is null and p_result is null)
        or (reviewed is null and jsonb_typeof(p_review)='object' and p_result is null)
        or (approved_at is not null and p_review is null and jsonb_typeof(p_result)='object'
          and approval_digest=encode(sha256(convert_to(jsonb_build_array(requested,reviewed)::text,'UTF8')),'hex')));
  return found;
end $$;

revoke all on function private.prepare_named_daily_command(jsonb),private.read_named_daily_command(uuid),
  private.approve_named_daily_command(uuid,text),private.dispatch_named_daily_command_production(uuid),
  public.claim_named_daily_command(uuid),public.finish_named_daily_command(uuid,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.claim_named_daily_command(uuid),public.finish_named_daily_command(uuid,jsonb,jsonb)
  to service_role;
