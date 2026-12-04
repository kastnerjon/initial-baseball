-- Operator-only input and readback. The application can only claim and finish.
create schema if not exists private;
create table private.daily_batch_items (
  batch uuid not null, position integer not null check (position between 1 and 15),
  requested jsonb not null, reviewed jsonb, approved_at timestamptz, approval_digest text,
  prior_reviews jsonb not null default '[]'::jsonb,
  ticket_hash bytea unique, expires timestamptz, lease uuid unique, lease_until timestamptz,
  puzzle_id text, needs_attention boolean not null default false,
  primary key(batch,position),
  check (approved_at is null or reviewed is not null),
  check ((approved_at is null) = (approval_digest is null)),
  check (jsonb_typeof(prior_reviews) = 'array'),
  check (puzzle_id is null or approved_at is not null)
);
alter table private.daily_batch_items enable row level security;
revoke all on private.daily_batch_items from public, anon, authenticated, service_role;

create function private.prepare_daily_batch(p_items jsonb) returns uuid
language plpgsql set search_path = pg_catalog as $$
declare b uuid := gen_random_uuid();
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 15
     or octet_length(p_items::text)>65536 then raise exception 'Invalid batch'; end if;
  insert into private.daily_batch_items(batch,position,requested)
    select b,n,v from jsonb_array_elements(p_items) with ordinality as x(v,n);
  if exists (select 1 from private.daily_batch_items where batch=b
             group by requested->>'puzzleDate',requested->>'editionKey' having count(*)>1)
     or exists (select 1 from private.daily_batch_items where batch=b
             group by requested->>'puzzleDate',requested->>'editionNumber' having count(*)>1)
    then raise exception 'Duplicate edition'; end if;
  return b;
end $$;

create function private.daily_batch_report(p_batch uuid) returns jsonb
language sql stable set search_path = pg_catalog as $$
  select jsonb_build_object(
    'reviewDigest',case when bool_and(reviewed is not null) then
      encode(sha256(convert_to(jsonb_agg(reviewed order by position)::text,'UTF8')),'hex') end,
    'items',jsonb_agg(jsonb_build_object('position',position,'preview',reviewed,
      'approvedAt',approved_at,'approvalDigest',approval_digest,
      'priorReviewCount',jsonb_array_length(prior_reviews),'verifiedPuzzleId',puzzle_id,'needsAttention',needs_attention,
      'retryAfter',coalesce(lease_until,expires)) order by position))
  from private.daily_batch_items where batch=p_batch group by batch
$$;

-- Exact ordered preview is the approval argument. Never infer consent from preparation.
create function private.approve_daily_schedule_and_issue(p_batch uuid,p_digest text) returns void
language plpgsql set search_path = pg_catalog as $$
begin
  perform 1 from private.daily_batch_items where batch=p_batch order by position for update;
  if not found or exists (select 1 from private.daily_batch_items where batch=p_batch
      and reviewed is null)
      or not exists (select 1 from private.daily_batch_items where batch=p_batch and approved_at is null)
      or p_digest is null or p_digest is distinct from (private.daily_batch_report(p_batch)->>'reviewDigest')
    then raise exception 'Review required'; end if;
  update private.daily_batch_items set approved_at=clock_timestamp(),approval_digest=p_digest
    where batch=p_batch and approved_at is null;
end $$;

-- Only refresh a reviewed, unfinished item whose exact draft has advanced.
-- Lock the draft as well as the item: an old worker can no longer schedule
-- its reviewed revision, even if it still holds an expired lease.
create function private.re_review_daily_batch_item(p_batch uuid,p_position integer,p_requested jsonb)
returns void language plpgsql set search_path = pg_catalog as $$
declare item private.daily_batch_items%rowtype;
begin
  select * into item from private.daily_batch_items
    where batch=p_batch and position=p_position for update;
  if not found or item.reviewed is null or item.puzzle_id is not null
    or jsonb_typeof(p_requested) is distinct from 'object'
    or octet_length(p_requested::text)>65536
    or (p_requested->>'puzzleDate') is distinct from (item.requested->>'puzzleDate')
    or (p_requested->>'editionKey') is distinct from (item.requested->>'editionKey')
    or (p_requested->>'editionNumber') is distinct from (item.requested->>'editionNumber')
    then raise exception 'Review required'; end if;
  perform 1 from public.official_daily_editorial_drafts d
    where d.occurrence_id=(item.reviewed->>'occurrenceId')::uuid
      and d.puzzle_date::text=p_requested->>'puzzleDate'
      and d.edition_key=p_requested->>'editionKey'
      and d.edition_number::text=p_requested->>'editionNumber'
      and d.created_by='chatops:assistant' and d.status='draft'
      and d.revision>(item.reviewed->>'revision')::integer
      and d.puzzle_date>(clock_timestamp() at time zone 'America/Los_Angeles')::date
    for update;
  if not found then raise exception 'Advanced draft required'; end if;
  update private.daily_batch_items set
    prior_reviews=prior_reviews||jsonb_build_array(jsonb_build_object(
      'requested',requested,'reviewed',reviewed,'approvedAt',approved_at,
      'approvalDigest',approval_digest,'supersededAt',clock_timestamp())),
    requested=p_requested,reviewed=null,approved_at=null,approval_digest=null,
    ticket_hash=null,expires=null,lease=null,lease_until=null,needs_attention=false
    where batch=p_batch and position=p_position;
end $$;

-- Explicit operator dispatch or recovery. Destination is a trusted QA origin.
create function private.dispatch_daily_batch(p_batch uuid,p_origin text) returns integer
language plpgsql set search_path = pg_catalog as $$
declare item record; ticket uuid; sent integer := 0;
begin
  if p_origin is null or p_origin !~ '^https://[a-z0-9-]+[.]vercel[.]app$'
    then raise exception 'Invalid preview origin'; end if;
  for item in select position from private.daily_batch_items where batch=p_batch
    and puzzle_id is null and (reviewed is null or approved_at is not null)
    and coalesce(lease_until,'-infinity') <= clock_timestamp()
    and coalesce(expires,'-infinity') <= clock_timestamp()
    order by position for update skip locked
  loop
    ticket := gen_random_uuid();
    update private.daily_batch_items set ticket_hash=sha256(uuid_send(ticket)),
      expires=clock_timestamp()+interval '2 minutes', lease=null,lease_until=null
      where batch=p_batch and position=item.position;
    perform net.http_post(url:=p_origin||'/admin/daily/editions/batch',
      body:=jsonb_build_object('ticket',ticket),timeout_milliseconds:=30000);
    sent := sent+1;
  end loop;
  return sent;
end $$;

create function public.claim_daily_batch_item(p_ticket uuid) returns jsonb
language sql security definer set search_path = pg_catalog as $$
  update private.daily_batch_items set ticket_hash=null,expires=null,lease=gen_random_uuid(),
    lease_until=clock_timestamp()+interval '3 minutes'
  where ticket_hash=sha256(uuid_send(p_ticket)) and expires>clock_timestamp()
    and lease is null and puzzle_id is null and (reviewed is null or approved_at is not null)
  returning jsonb_build_object('lease',lease,'requested',requested,'reviewed',reviewed)
$$;

create function public.finish_daily_batch_item(p_lease uuid,p_preview jsonb,p_puzzle text,p_failed boolean)
returns boolean language plpgsql security definer set search_path = pg_catalog as $$
begin
  update private.daily_batch_items set lease=null,lease_until=null,needs_attention=p_failed,
    reviewed=coalesce(reviewed,p_preview),puzzle_id=p_puzzle
  where lease=p_lease and lease_until>clock_timestamp() and puzzle_id is null and (
    (p_failed and p_preview is null and p_puzzle is null) or
    (not p_failed and reviewed is null and jsonb_typeof(p_preview)='object' and p_puzzle is null) or
    (not p_failed and approved_at is not null and p_preview is null
      and p_puzzle='daily-ed-v1-'||(reviewed->>'occurrenceId')));
  return found;
end $$;

revoke all on function private.prepare_daily_batch(jsonb),
  private.daily_batch_report(uuid),private.approve_daily_schedule_and_issue(uuid,text),
  private.re_review_daily_batch_item(uuid,integer,jsonb),private.dispatch_daily_batch(uuid,text),
  public.claim_daily_batch_item(uuid),public.finish_daily_batch_item(uuid,jsonb,text,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.claim_daily_batch_item(uuid),
  public.finish_daily_batch_item(uuid,jsonb,text,boolean) to service_role;
