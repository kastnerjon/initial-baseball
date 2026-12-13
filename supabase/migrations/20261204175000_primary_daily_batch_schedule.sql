-- Add primary scheduling to the existing private ticket transport.
-- Existing secondary approvals, immutable publications and result IDs remain intact.
alter table private.daily_batch_items
  add column kind text not null default 'secondary' check (kind in ('primary','secondary')),
  add column primary_record_id text,
  add constraint primary_batch_result_check check (
    (kind='secondary' and primary_record_id is null) or
    (kind='primary' and puzzle_id is null and (primary_record_id is null or approved_at is not null)));

create function private.prepare_primary_daily_batch(p_items jsonb) returns uuid
language plpgsql set search_path = pg_catalog as $$
declare b uuid := gen_random_uuid();
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 15
     or octet_length(p_items::text)>65536 then raise exception 'Invalid batch'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) x(v)
    where jsonb_typeof(v) is distinct from 'object'
      or (v->>'puzzleDate') is null or (v->>'puzzleDate') !~ '^\d{4}-\d{2}-\d{2}$'
      or jsonb_typeof(v->'canonicalPlayerIds') is distinct from 'array'
      or v->'schedule' is distinct from 'true'::jsonb)
    then raise exception 'Invalid primary request'; end if;
  -- Reject padded, empty, or nonstring IDs rather than reviewing a different
  -- normalized roster from the one persisted in the operator record.
  if exists (select 1 from jsonb_array_elements(p_items) x(v)
    where jsonb_array_length(v->'canonicalPlayerIds') <> 9
      or (select count(distinct id) from jsonb_array_elements(v->'canonicalPlayerIds') a(id)) <> 9
      or exists (select 1 from jsonb_array_elements(v->'canonicalPlayerIds') a(id)
        where jsonb_typeof(id) <> 'string' or id#>>'{}' = ''
          or (id#>>'{}') collate "C" !~ '^[A-Za-z0-9_-]+$'))
    then raise exception 'Invalid primary player IDs'; end if;
  insert into private.daily_batch_items(batch,position,kind,requested)
    select b,n,'primary',v from jsonb_array_elements(p_items) with ordinality as x(v,n);
  if exists (select 1 from private.daily_batch_items where batch=b
    group by requested->>'puzzleDate' having count(*)>1) then raise exception 'Duplicate date'; end if;
  return b;
end $$;

create or replace function private.daily_batch_report(p_batch uuid) returns jsonb
language sql stable set search_path = pg_catalog as $$
  select jsonb_build_object(
    'reviewDigest',case when bool_and(reviewed is not null) then
      encode(sha256(convert_to(jsonb_agg(reviewed order by position)::text,'UTF8')),'hex') end,
    'items',jsonb_agg(jsonb_build_object('position',position,'kind',kind,'preview',reviewed,
      'approvedAt',approved_at,'approvalDigest',approval_digest,
      'priorReviewCount',jsonb_array_length(prior_reviews),'verifiedPuzzleId',puzzle_id,'verifiedPrimaryRecordId',primary_record_id,'needsAttention',needs_attention,
      'retryAfter',coalesce(lease_until,expires)) order by position))
  from private.daily_batch_items where batch=p_batch group by batch
$$;

create or replace function private.approve_daily_schedule_and_issue(p_batch uuid,p_digest text) returns void
language plpgsql set search_path = pg_catalog as $$
begin
  perform 1 from private.daily_batch_items where batch=p_batch order by position for update;
  if not found or exists (select 1 from private.daily_batch_items where batch=p_batch
      and (reviewed is null or kind <> 'secondary'))
      or not exists (select 1 from private.daily_batch_items where batch=p_batch and approved_at is null)
      or p_digest is null or p_digest is distinct from (private.daily_batch_report(p_batch)->>'reviewDigest')
    then raise exception 'Review required'; end if;
  update private.daily_batch_items set approved_at=clock_timestamp(),approval_digest=p_digest
    where batch=p_batch and approved_at is null;
end $$;

create function private.approve_primary_daily_schedule(p_batch uuid,p_digest text) returns void
language plpgsql set search_path = pg_catalog as $$
begin
  perform 1 from private.daily_batch_items where batch=p_batch order by position for update;
  if not found or exists (select 1 from private.daily_batch_items where batch=p_batch
      and (reviewed is null or kind <> 'primary'))
      or not exists (select 1 from private.daily_batch_items where batch=p_batch and approved_at is null)
      or p_digest is null or p_digest is distinct from (private.daily_batch_report(p_batch)->>'reviewDigest')
    then raise exception 'Review required'; end if;
  update private.daily_batch_items set approved_at=clock_timestamp(),approval_digest=p_digest
    where batch=p_batch and approved_at is null;
end $$;

create or replace function private.re_review_daily_batch_item(p_batch uuid,p_position integer,p_requested jsonb)
returns void language plpgsql set search_path = pg_catalog as $$
declare item private.daily_batch_items%rowtype;
begin
  select * into item from private.daily_batch_items
    where batch=p_batch and position=p_position for update;
  if not found or item.kind <> 'secondary' or item.reviewed is null or item.puzzle_id is not null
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

create or replace function private.dispatch_daily_batch(p_batch uuid,p_origin text) returns integer
language plpgsql set search_path = pg_catalog as $$
declare item record; ticket uuid; sent integer := 0;
begin
  if p_origin is null or p_origin !~ '^https://[a-z0-9-]+[.]vercel[.]app$'
    then raise exception 'Invalid preview origin'; end if;
  for item in select position from private.daily_batch_items where batch=p_batch
    and puzzle_id is null and primary_record_id is null and (reviewed is null or approved_at is not null)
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

create or replace function public.claim_daily_batch_item(p_ticket uuid) returns jsonb
language sql security definer set search_path = pg_catalog as $$
  update private.daily_batch_items set ticket_hash=null,expires=null,lease=gen_random_uuid(),
    lease_until=clock_timestamp()+interval '3 minutes'
  where ticket_hash=sha256(uuid_send(p_ticket)) and expires>clock_timestamp()
    and lease is null and puzzle_id is null and primary_record_id is null and (reviewed is null or approved_at is not null)
  returning jsonb_build_object('kind',kind,'lease',lease,'requested',requested,'reviewed',reviewed)
$$;

create or replace function public.finish_daily_batch_item(p_lease uuid,p_preview jsonb,p_puzzle text,p_failed boolean)
returns boolean language plpgsql security definer set search_path = pg_catalog as $$
begin
  update private.daily_batch_items set lease=null,lease_until=null,needs_attention=p_failed,
    reviewed=coalesce(reviewed,p_preview),puzzle_id=p_puzzle
  where lease=p_lease and lease_until>clock_timestamp() and puzzle_id is null and primary_record_id is null and (
    (p_failed and p_preview is null and p_puzzle is null) or
    (not p_failed and reviewed is null and jsonb_typeof(p_preview)='object' and p_puzzle is null) or
    (kind='secondary' and not p_failed and approved_at is not null and p_preview is null
      and p_puzzle='daily-ed-v1-'||(reviewed->>'occurrenceId')));
  return found;
end $$;

-- The worker supplies a domain-constructed scheduled record. This RPC is the
-- persistence fence, not an alternative lineup generator: only an exact
-- owner-approved missing date can be inserted. No existing row is updated.
-- Claim, insertion and result marking cannot be split by a lost response.
create function public.finish_primary_daily_schedule(p_lease uuid,p_record jsonb)
returns boolean language plpgsql security definer set search_path = pg_catalog as $$
declare item private.daily_batch_items%rowtype; rec public.daily_editorial_puzzles%rowtype;
  ids jsonb; expected_selections jsonb;
begin
  select * into item from private.daily_batch_items where lease=p_lease
    and kind='primary' and primary_record_id is null and approved_at is not null
    and lease_until>clock_timestamp() for update;
  if not found then return false; end if;
  rec := jsonb_populate_record(null::public.daily_editorial_puzzles,p_record);
  ids := item.requested->'canonicalPlayerIds';
  if jsonb_typeof(ids) is distinct from 'array' or jsonb_array_length(ids)<>9
    then raise exception 'Primary review mismatch'; end if;
  select jsonb_agg(jsonb_build_object('slot',n,'canonicalPlayerId',v,'source','manual') order by n)
    into expected_selections from jsonb_array_elements(ids) with ordinality as x(v,n);
  if (select count(distinct v) from jsonb_array_elements(ids) x(v))<>9
    or exists(select 1 from jsonb_array_elements(ids) x(v) where jsonb_typeof(v)<>'string')
    or rec.puzzle_date::text is distinct from item.requested->>'puzzleDate'
    or rec.puzzle_date::text is distinct from item.reviewed->>'puzzleDate'
    or rec.puzzle_number::text is distinct from item.reviewed->>'puzzleNumber'
    or rec.id is distinct from ('daily-'||rec.puzzle_date::text||'-v1')
    or rec.id is distinct from item.reviewed->>'recordId'
    or rec.selections is distinct from expected_selections
    or ids is distinct from (select jsonb_agg(s->'canonicalPlayerId' order by n)
      from jsonb_array_elements(item.reviewed->'selections') with ordinality x(s,n))
    or rec.status is distinct from 'scheduled' or rec.version is distinct from 1
    or rec.revision is distinct from 1 or rec.lineup_contract_version is distinct from 1
    or rec.created_by is distinct from 'chatops:assistant' or rec.updated_by is distinct from rec.created_by
    or rec.scheduled_by is distinct from rec.created_by
    or rec.published_at is not null or rec.published_by is not null
    or rec.archived_at is not null or rec.archived_by is not null
    or rec.puzzle_date <= (clock_timestamp() at time zone 'America/Los_Angeles')::date
    then raise exception 'Primary review mismatch'; end if;
  insert into public.daily_editorial_puzzles select (rec).* on conflict do nothing;
  if not found then raise exception 'Primary date already exists'; end if;
  -- Recheck after a possible unique-index wait; raise rolls back the insert.
  if rec.puzzle_date <= (clock_timestamp() at time zone 'America/Los_Angeles')::date
    or item.lease_until <= clock_timestamp() then raise exception 'Primary lease or date expired'; end if;
  update private.daily_batch_items set primary_record_id=rec.id,lease=null,lease_until=null,needs_attention=false
    where batch=item.batch and position=item.position;
  return true;
end $$;
revoke all on function private.prepare_primary_daily_batch(jsonb),private.approve_primary_daily_schedule(uuid,text),
  public.finish_primary_daily_schedule(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.finish_primary_daily_schedule(uuid,jsonb) to service_role;
