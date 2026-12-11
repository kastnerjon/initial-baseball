-- Save an approved future prepared-primary revision and its batch receipt together.
create function public.finish_primary_daily_revision(p_lease uuid,p_record jsonb)
returns boolean language plpgsql security definer set search_path = pg_catalog as $$
declare
  item private.daily_batch_items%rowtype;
  rec public.daily_editorial_puzzles%rowtype;
  ids jsonb;
  expected_selections jsonb;
  prior_revision integer;
begin
  select * into item from private.daily_batch_items where lease=p_lease
    and kind='primary' and primary_record_id is null and approved_at is not null
    and lease_until>clock_timestamp() for update;
  if not found then return false; end if;

  rec := jsonb_populate_record(null::public.daily_editorial_puzzles,p_record);
  ids := item.requested->'canonicalPlayerIds';
  if jsonb_typeof(ids) is distinct from 'array' or jsonb_array_length(ids)<>9
    or jsonb_typeof(item.requested->'expectedRevision') is distinct from 'number'
    or item.requested->>'expectedRevision' !~ '^[0-9]{1,10}$'
    or item.requested->'expectedRevision' is distinct from item.reviewed->'expectedRevision'
    then raise exception 'Primary revision approval mismatch'; end if;
  prior_revision := (item.requested->>'expectedRevision')::integer;
  select jsonb_agg(jsonb_build_object('slot',n,'canonicalPlayerId',v,'source','manual') order by n)
    into expected_selections from jsonb_array_elements(ids) with ordinality as x(v,n);

  if (select count(distinct v) from jsonb_array_elements(ids) x(v))<>9
    or exists(select 1 from jsonb_array_elements(ids) x(v) where jsonb_typeof(v)<>'string')
    or rec.puzzle_date::text is distinct from item.requested->>'puzzleDate'
    or rec.puzzle_date::text is distinct from item.reviewed->>'puzzleDate'
    or rec.puzzle_number::text is distinct from item.reviewed->>'puzzleNumber'
    or rec.id is distinct from item.reviewed->>'recordId'
    or rec.id is distinct from ('daily-'||rec.puzzle_date::text||'-v1')
    or rec.status is distinct from 'scheduled'
    or rec.revision::bigint is distinct from prior_revision::bigint+1
    or rec.selections is distinct from expected_selections
    or ids is distinct from (select jsonb_agg(s->'canonicalPlayerId' order by n)
      from jsonb_array_elements(item.reviewed->'selections') with ordinality x(s,n))
    or rec.updated_by is distinct from 'chatops:assistant' or rec.updated_at is null
    or rec.prepared_snapshot is null or rec.prepared_snapshot ? 'preparedAt'
    or coalesce(item.reviewed->>'preparedDigest','') !~ '^[a-f0-9]{64}$'
    or not coalesce(rec.puzzle_date >= public.original_primary_prepared_cutoff(),false)
    or rec.puzzle_date <= (clock_timestamp() at time zone 'America/Los_Angeles')::date
    then raise exception 'Primary revision approval mismatch'; end if;

  update public.daily_editorial_puzzles set
    selections=rec.selections, revision=rec.revision, updated_by=rec.updated_by,
    updated_at=rec.updated_at, prepared_snapshot=rec.prepared_snapshot
    where id=rec.id and puzzle_date=rec.puzzle_date and puzzle_number=rec.puzzle_number
      and status='scheduled' and revision=prior_revision and version=1
      and lineup_contract_version=1 and sealed_snapshot_date is null;
  if not found then raise exception 'Scheduled primary revision changed'; end if;

  if rec.puzzle_date <= (clock_timestamp() at time zone 'America/Los_Angeles')::date
    or item.lease_until <= clock_timestamp() then raise exception 'Primary lease or date expired'; end if;
  update private.daily_batch_items set primary_record_id=rec.id,lease=null,lease_until=null,needs_attention=false
    where batch=item.batch and position=item.position;
  return true;
end $$;
revoke all on function public.finish_primary_daily_revision(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.finish_primary_daily_revision(uuid,jsonb) to service_role;
