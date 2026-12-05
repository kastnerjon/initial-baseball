-- DISPOSABLE POSTGRESQL PROOF ONLY. Not an installable migration or release authorization.
-- Existing staged receipts and editorial rows are deliberately not backfilled.
alter table public.daily_editorial_puzzles
  add column sealed_snapshot_date date references public.original_primary_snapshots(puzzle_date)
    on update restrict on delete restrict,
  add constraint original_primary_seal_same_date check
    (sealed_snapshot_date is null or sealed_snapshot_date = puzzle_date);

-- Preserve the former editorial update surface, but require the explicit seal RPC
-- to set the new column. This must be rechecked against installed grants before migration.
-- TRUNCATE is not MVCC-safe; a trigger reading sealed rows under an older snapshot
-- cannot reliably protect them. No application workflow requires this destructive privilege.
revoke update, truncate, trigger on public.daily_editorial_puzzles from service_role;
grant update (id,puzzle_date,puzzle_number,version,revision,status,lineup_contract_version,selections,
  created_at,created_by,updated_at,updated_by,scheduled_at,scheduled_by,published_at,published_by,
  archived_at,archived_by) on public.daily_editorial_puzzles to service_role;

do $$ begin
  if has_column_privilege('service_role','public.daily_editorial_puzzles','sealed_snapshot_date','update')
     or has_table_privilege('service_role','public.daily_editorial_puzzles','truncate')
     or has_table_privilege('service_role','public.daily_editorial_puzzles','trigger')
  then raise exception 'Unexpected inherited editorial privileges'; end if;
end $$;

create function public.guard_sealed_original_primary_editorial() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare s public.original_primary_snapshots%rowtype;
begin
  if tg_op = 'INSERT' then
    if new.sealed_snapshot_date is not null then
      raise exception 'Explicit original primary seal required' using errcode='22023';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.sealed_snapshot_date is not null then
      raise exception 'Sealed original primary cannot be deleted' using errcode='22023';
    end if;
    return old;
  end if;
  if old.sealed_snapshot_date is null then
    if new.sealed_snapshot_date is null then return new; end if;
    select * into s from public.original_primary_snapshots where puzzle_date=old.puzzle_date;
    if not found or new.sealed_snapshot_date is distinct from old.puzzle_date
      or old.status <> 'scheduled' or old.version <> 1 or old.lineup_contract_version <> 1
      or old.id <> 'daily-' || old.puzzle_date::text || '-v1'
      or split_part(s.puzzle_id, '-editorial-', 1) <> 'daily-' || old.puzzle_date::text
      or new.revision::bigint <> old.revision::bigint + 1
      or (to_jsonb(new)-array['sealed_snapshot_date','revision','updated_at','updated_by'])
         is distinct from (to_jsonb(old)-array['sealed_snapshot_date','revision','updated_at','updated_by'])
      or s.editorial_revision <> old.revision or s.puzzle_number <> old.puzzle_number
      or old.puzzle_date <= (clock_timestamp() at time zone 'America/Los_Angeles')::date
      or (select jsonb_agg(jsonb_build_array(x->'slot',x->'canonicalPlayerId') order by (x->>'slot')::int)
           from jsonb_array_elements(old.selections) x) is distinct from
         (select jsonb_agg(jsonb_build_array(p->'pitchNumber',p->'canonicalPlayerId') order by n)
           from jsonb_array_elements(s.clue_snapshot->'pitches') with ordinality a(p,n))
    then raise exception 'Original primary seal mismatch' using errcode='22023'; end if;
    return new;
  end if;
  -- The marker is in the locked editorial tuple, not an existence check against a
  -- separate relation that a stale transaction could miss. Preserve all content.
  if (to_jsonb(new)-array['revision','status','updated_at','updated_by','published_at','published_by','archived_at','archived_by'])
       is distinct from
     (to_jsonb(old)-array['revision','status','updated_at','updated_by','published_at','published_by','archived_at','archived_by'])
    or new.revision::bigint <> old.revision::bigint + 1
    or not (
      (new.status=old.status and
        (new.published_at,new.published_by,new.archived_at,new.archived_by) is not distinct from
        (old.published_at,old.published_by,old.archived_at,old.archived_by))
      or (old.status='scheduled' and new.status='published')
      or (old.status='published' and new.status='archived' and
        (new.published_at,new.published_by) is not distinct from (old.published_at,old.published_by))
    )
  then raise exception 'Sealed original primary cannot be changed' using errcode='22023'; end if;
  return new;
end $$;
revoke all on function public.guard_sealed_original_primary_editorial() from public,anon,authenticated,service_role;
create trigger guard_sealed_original_primary before insert or update or delete
on public.daily_editorial_puzzles for each row execute function public.guard_sealed_original_primary_editorial();

-- Narrow privileged boundary: only this RPC may set the marker via service_role.
-- Trusted server must validate full clue payload, compute ID and obtain explicit
-- editorial approval before invocation. No caller exists in this proof.
create function public.seal_original_primary(p_date date,p_number integer,p_id text,
  p_revision integer,p_clues jsonb,p_actor text) returns text
language plpgsql security definer set search_path = '' as $$
declare e public.daily_editorial_puzzles%rowtype; s public.original_primary_snapshots%rowtype;
begin
  if p_date is null or not isfinite(p_date) or p_number is null or p_number<1
    or p_id is null or p_revision is null or p_revision<0 or p_revision=2147483647
    or p_clues is null or p_actor is null or btrim(p_actor)=''
  then raise exception 'Invalid original primary seal' using errcode='22023'; end if;
  select * into e from public.daily_editorial_puzzles where puzzle_date=p_date for update;
  if not found then return 'conflict'; end if;
  select * into s from public.original_primary_snapshots where puzzle_date=p_date;
  if found then
    if (s.puzzle_number,s.puzzle_id,s.ruleset_version,s.editorial_revision,s.clue_snapshot)
         is distinct from (p_number,p_id,'points-v4'::text,p_revision,p_clues)
    then return 'conflict'; end if;
    if e.sealed_snapshot_date is not null then return 'existing'; end if;
  elsif e.sealed_snapshot_date is not null then
    raise exception 'Original primary receipt missing' using errcode='22023';
  end if;
  if e.status <> 'scheduled' or e.revision <> p_revision or e.puzzle_number <> p_number
    or e.version <> 1 or e.lineup_contract_version <> 1
    or e.id <> 'daily-' || p_date::text || '-v1'
    or split_part(p_id, '-editorial-', 1) <> 'daily-' || p_date::text
    or p_date <= (clock_timestamp() at time zone 'America/Los_Angeles')::date
  then return 'conflict'; end if;
  if s.puzzle_date is null then
    insert into public.original_primary_snapshots
      (puzzle_date,puzzle_number,puzzle_id,ruleset_version,editorial_revision,clue_snapshot)
    values(p_date,p_number,p_id,'points-v4',p_revision,p_clues);
  end if;
  update public.daily_editorial_puzzles set sealed_snapshot_date=p_date,
    revision=revision+1,updated_at=clock_timestamp(),updated_by=p_actor
    where puzzle_date=p_date;
  return 'created';
end $$;
revoke all on function public.seal_original_primary(date,integer,text,integer,jsonb,text)
  from public,anon,authenticated,service_role;
grant execute on function public.seal_original_primary(date,integer,text,integer,jsonb,text) to service_role;
