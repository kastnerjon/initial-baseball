-- Additive, inactive until the owner provisions a future cutoff and matching app settings.
-- Existing receipt/marker and date fence remain authoritative. No backfill.
create table private.original_primary_release_policy (
  singleton boolean primary key default true check (singleton),
  required_from date check (required_from between date '0001-01-01' and date '9999-12-31')
);
alter table private.original_primary_release_policy enable row level security;
revoke all on private.original_primary_release_policy from public,anon,authenticated,service_role;
insert into private.original_primary_release_policy(singleton,required_from) values(true,null);

-- The application can inspect but never configure this policy.
create function public.original_primary_release_cutoff() returns date
language sql volatile security definer set search_path = '' as $$
  select required_from from private.original_primary_release_policy where singleton
$$;
revoke all on function public.original_primary_release_cutoff() from public,anon,authenticated,service_role;
grant execute on function public.original_primary_release_cutoff() to service_role;

alter table public.original_primary_snapshots add column issuance_mode text not null default 'advance'
  check (issuance_mode in ('advance','release'));
-- Existing named INSERT grants deliberately exclude issuance_mode.
do $$ begin
  if has_column_privilege('service_role','public.original_primary_snapshots','issuance_mode','insert')
    or has_table_privilege('service_role','private.original_primary_release_policy','INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
    or has_any_column_privilege('service_role','private.original_primary_release_policy','INSERT,UPDATE')
    or has_function_privilege('anon','public.original_primary_release_cutoff()','execute')
    or has_function_privilege('authenticated','public.original_primary_release_cutoff()','execute')
  then raise exception 'Unexpected release policy privilege'; end if;
end $$;

create or replace function public.guard_original_primary_snapshot() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare e public.daily_editorial_puzzles%rowtype;
begin
  select * into e from public.daily_editorial_puzzles where puzzle_date=new.puzzle_date for update;
  if not found or e.status <> 'scheduled' or e.version <> 1 or e.lineup_contract_version <> 1
    or e.id <> 'daily-' || new.puzzle_date::text || '-v1'
    or e.revision <> new.editorial_revision or e.puzzle_number <> new.puzzle_number
    or split_part(new.puzzle_id, '-editorial-', 1) <> 'daily-' || new.puzzle_date::text
    or (select jsonb_agg(jsonb_build_array(s->'slot',s->'canonicalPlayerId') order by (s->>'slot')::int)
        from jsonb_array_elements(e.selections) s) is distinct from
       (select jsonb_agg(jsonb_build_array(p->'pitchNumber',p->'canonicalPlayerId') order by n)
        from jsonb_array_elements(new.clue_snapshot->'pitches') with ordinality a(p,n))
  then raise exception 'Original primary source mismatch' using errcode='22023'; end if;
  new.issued_at := clock_timestamp();
  if new.issuance_mode = 'release' then
    if public.original_primary_release_cutoff() is null
      or new.puzzle_date < public.original_primary_release_cutoff()
      or new.puzzle_date <> (new.issued_at at time zone 'America/Los_Angeles')::date
    then raise exception 'Automatic issuance requires the current release date' using errcode='22023'; end if;
  elsif new.puzzle_date <= (new.issued_at at time zone 'America/Los_Angeles')::date
    or new.puzzle_date >= public.original_primary_release_cutoff()
  then raise exception 'Forward issuance requires a legacy future date' using errcode='22023'; end if;
  return new;
end $$;

create or replace function public.guard_sealed_original_primary_editorial() returns trigger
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
      or (s.issuance_mode = 'advance' and
        (old.puzzle_date <= (clock_timestamp() at time zone 'America/Los_Angeles')::date
          or old.puzzle_date >= public.original_primary_release_cutoff()))
      or (s.issuance_mode = 'release' and
        (public.original_primary_release_cutoff() is null
          or old.puzzle_date < public.original_primary_release_cutoff()
          or old.puzzle_date <> (clock_timestamp() at time zone 'America/Los_Angeles')::date))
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

create or replace function public.guard_original_primary_date() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare d date; today date;
begin
  for d in select distinct v from unnest(array[
    case when tg_op <> 'INSERT' then old.puzzle_date end,
    case when tg_op <> 'DELETE' then new.puzzle_date end]) v
    where v is not null order by v
  loop
    if d not between date '0001-01-01' and date '9999-12-31'
      then raise exception 'Invalid primary date' using errcode='22023'; end if;
    if not pg_try_advisory_xact_lock(736589,d-date '2000-01-01')
      then raise exception 'Primary date busy' using errcode='40001'; end if;
  end loop;
  today := (clock_timestamp() at time zone 'America/Los_Angeles')::date;
  if tg_op = 'DELETE' then
    if old.puzzle_date <= today then raise exception 'Released primary date cannot be removed' using errcode='22023'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    -- Legacy same-day owner reset creates a draft, then explicitly schedules it.
    if new.puzzle_date < today or (new.puzzle_date=today and new.status<>'draft')
      then raise exception 'Primary date has rolled over' using errcode='22023'; end if;
    return new;
  end if;
  if new.puzzle_date is distinct from old.puzzle_date
    and least(new.puzzle_date,old.puzzle_date)<=today
    then raise exception 'Released primary date cannot move' using errcode='22023'; end if;
  if old.puzzle_date > today then return new; end if;
  -- The existing seal guard checks exact receipt, roster, revision and unchanged content.
  if old.puzzle_date = today and old.puzzle_date >= public.original_primary_release_cutoff()
    and old.sealed_snapshot_date is null and new.sealed_snapshot_date = old.puzzle_date
    and new.puzzle_date = old.puzzle_date then return new; end if;
  -- Preserve existing historical publication/archive audit transitions, but no
  -- changes to content or a transition from a released lineup to fallback.
  if ((old.status='scheduled' and new.status='published')
      or (old.status='published' and new.status='archived'))
    and (to_jsonb(old)-array['status','revision','updated_at','updated_by','published_at','published_by','archived_at','archived_by'])
        is not distinct from
        (to_jsonb(new)-array['status','revision','updated_at','updated_by','published_at','published_by','archived_at','archived_by'])
    then return new; end if;
  -- Existing, separately authorized same-day corrections/reset remain legal.
  -- The trusted application's action timestamp and actual SQL statement must
  -- both be from today: an old request cannot become a same-day correction
  -- merely by waiting on a tuple lock. This is a date fence, not authorization.
  if old.puzzle_date=today and old.sealed_snapshot_date is null
    and (new.updated_at at time zone 'America/Los_Angeles')::date=today
    and (statement_timestamp() at time zone 'America/Los_Angeles')::date=today
    and new.puzzle_date=old.puzzle_date
    and (to_jsonb(old)-array['status','revision','selections','updated_at','updated_by','scheduled_at','scheduled_by'])
        is not distinct from
        (to_jsonb(new)-array['status','revision','selections','updated_at','updated_by','scheduled_at','scheduled_by'])
    and ((old.status='draft' and new.status in ('draft','scheduled'))
      or (old.status='scheduled' and new.status='scheduled'))
    then return new; end if;
  raise exception 'Primary date has rolled over' using errcode='22023';
end $$;

create or replace function public.read_authoritative_original_primary(p_date date) returns jsonb
language plpgsql volatile security invoker set search_path = '' set lock_timeout = '5s' as $$
declare result jsonb; observed timestamptz;
begin
  if p_date is null or p_date not between date '0001-01-01' and date '9999-12-31'
    or current_setting('transaction_isolation') <> 'read committed'
  then raise exception 'Invalid primary read' using errcode='22023'; end if;
  perform pg_advisory_xact_lock_shared(736589,p_date-date '2000-01-01');
  observed := clock_timestamp();
  if p_date > (observed at time zone 'America/Los_Angeles')::date
    then raise exception 'Primary date not released' using errcode='22023'; end if;
  select jsonb_build_object('editorial',to_jsonb(e),'receipt',to_jsonb(s),'observed_at',observed,'required_from',public.original_primary_release_cutoff())
    into result
    from (select p_date as puzzle_date) d
    left join public.daily_editorial_puzzles e on e.puzzle_date=d.puzzle_date
    left join public.original_primary_snapshots s on s.puzzle_date=e.sealed_snapshot_date;
  return result;
end $$;

-- Repeat the content fence at deferred constraint evaluation, ordinarily COMMIT.
-- Linearization is the final deferred validation while holding the date lock,
-- NOT WAL commit visibility. A writer passing just before midnight may become
-- visible just after midnight; release waits for its commit or rollback and
-- seals the resulting coherent revision. A writer still awaiting its final
-- check at midnight is rejected. Never claim a strict WAL visibility cutoff.
-- Trusted SQL clients must not force deferred constraints early; the PostgREST
-- application transaction does not expose SET CONSTRAINTS or prepared transactions.
-- The release RPC and coherent reader serialize behind the existing advisory lock.
create function public.guard_forward_primary_release_write() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare start_date date; today date; d date;
begin
  start_date := public.original_primary_release_cutoff();
  if start_date is null then return null; end if;
  today := (clock_timestamp() at time zone 'America/Los_Angeles')::date;
  if tg_op = 'UPDATE' and old.puzzle_date = new.puzzle_date then
    if old.sealed_snapshot_date is null and new.sealed_snapshot_date = old.puzzle_date then
      if old.puzzle_date >= start_date and old.puzzle_date <> today
      then raise exception 'Automatic release date changed' using errcode='22023'; end if;
      -- The existing immutable seal guard verifies this exact marker transition.
      return null;
    end if;
    if old.sealed_snapshot_date = old.puzzle_date
      and new.sealed_snapshot_date = old.puzzle_date
      and ((old.status = 'scheduled' and new.status = 'published')
        or (old.status = 'published' and new.status = 'archived'))
      and (to_jsonb(new)-array['status','revision','updated_at','updated_by','published_at','published_by','archived_at','archived_by'])
        is not distinct from
          (to_jsonb(old)-array['status','revision','updated_at','updated_by','published_at','published_by','archived_at','archived_by'])
    then return null; end if;
  end if;
  if tg_op <> 'DELETE' and new.puzzle_date >= start_date
    and new.sealed_snapshot_date is null and new.status not in ('draft','scheduled')
  then raise exception 'Governed primary must remain scheduled until release' using errcode='22023'; end if;
  for d in select distinct v from unnest(array[
    case when tg_op <> 'INSERT' then old.puzzle_date end,
    case when tg_op <> 'DELETE' then new.puzzle_date end]) v
    where v is not null
  loop
    if d >= start_date and d <= today
    then raise exception 'Permanent primary release boundary' using errcode='22023'; end if;
  end loop;
  return null;
end $$;
revoke all on function public.guard_forward_primary_release_write() from public,anon,authenticated,service_role;
-- AFTER triggers cannot silently skip the row; both enforce the same predicate.
create trigger check_forward_primary_release_write after insert or update or delete
on public.daily_editorial_puzzles for each row execute function public.guard_forward_primary_release_write();
create constraint trigger check_forward_primary_release_commit after insert or update or delete
on public.daily_editorial_puzzles deferrable initially deferred
for each row execute function public.guard_forward_primary_release_write();

-- Trusted server materializes the full private clue snapshot and validates its ID.
-- Database owns the cutoff, exact current Pacific date, tuple revision and roster.
create function public.release_original_primary(p_date date,p_number integer,p_id text,
  p_revision integer,p_clues jsonb,p_required_from date) returns text
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare e public.daily_editorial_puzzles%rowtype; s public.original_primary_snapshots%rowtype;
  start_date date; today date;
begin
  if p_date is null or p_date not between date '0001-01-01' and date '9999-12-31'
    or p_number is null or p_number<1 or p_id is null or p_revision is null
    or p_revision<0 or p_revision=2147483647 or p_clues is null
    or current_setting('transaction_isolation') <> 'read committed'
  then raise exception 'Invalid automatic primary release' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(736589,p_date-date '2000-01-01');
  -- A policy change cannot cross the receipt transaction.
  select required_from into start_date from private.original_primary_release_policy
    where singleton for share;
  today := (clock_timestamp() at time zone 'America/Los_Angeles')::date;
  if start_date is null or start_date is distinct from p_required_from
    or p_date < start_date or p_date > today then return 'conflict'; end if;
  select * into e from public.daily_editorial_puzzles where puzzle_date=p_date for update;
  if not found then return 'conflict'; end if;
  select * into s from public.original_primary_snapshots where puzzle_date=p_date;
  if found then
    if e.sealed_snapshot_date=p_date and
      (s.puzzle_number,s.puzzle_id,s.ruleset_version,s.editorial_revision,s.clue_snapshot)
        is not distinct from (p_number,p_id,'points-v4'::text,p_revision,p_clues)
    then return 'existing'; end if;
    -- Never promote an unmarked staged receipt into automatic release.
    return 'conflict';
  elsif e.sealed_snapshot_date is not null then
    raise exception 'Original primary receipt missing' using errcode='22023';
  end if;
  if p_date <> today or e.status <> 'scheduled' or e.revision <> p_revision
    or e.puzzle_number <> p_number or e.version <> 1 or e.lineup_contract_version <> 1
    or e.id <> 'daily-' || p_date::text || '-v1'
    or split_part(p_id, '-editorial-', 1) <> 'daily-' || p_date::text
  then return 'conflict'; end if;
  insert into public.original_primary_snapshots
    (puzzle_date,puzzle_number,puzzle_id,ruleset_version,editorial_revision,clue_snapshot,issuance_mode)
    values(p_date,p_number,p_id,'points-v4',p_revision,p_clues,'release');
  update public.daily_editorial_puzzles set sealed_snapshot_date=p_date,
    revision=revision+1,updated_at=clock_timestamp(),updated_by='system:original-primary-release'
    where puzzle_date=p_date;
  return 'created';
end $$;
revoke all on function public.release_original_primary(date,integer,text,integer,jsonb,date)
  from public,anon,authenticated,service_role;
grant execute on function public.release_original_primary(date,integer,text,integer,jsonb,date) to service_role;
do $$ begin
  if has_function_privilege('anon','public.release_original_primary(date,integer,text,integer,jsonb,date)','execute')
    or has_function_privilege('authenticated','public.release_original_primary(date,integer,text,integer,jsonb,date)','execute')
    or not has_function_privilege('service_role','public.release_original_primary(date,integer,text,integer,jsonb,date)','execute')
    or has_column_privilege('service_role','public.daily_editorial_puzzles','sealed_snapshot_date','update')
    or has_table_privilege('service_role','public.original_primary_snapshots','UPDATE,DELETE,TRUNCATE,TRIGGER')
  then raise exception 'Unexpected automatic release privilege'; end if;
end $$;

-- Every legacy beta writer, including older application deployments, crosses this
-- storage boundary. Lock policy through the INSERT transaction; existing copies
-- remain readable and no other series is affected.
create function public.guard_forward_primary_beta_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare start_date date;
begin
  if new.series_version = 'archive-beta-v1' then
    select required_from into start_date from private.original_primary_release_policy where singleton for share;
    if start_date is not null and new.puzzle_date >= start_date
    then raise exception 'Covered primary cannot issue an archive beta copy' using errcode='22023'; end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_forward_primary_beta_insert() from public,anon,authenticated,service_role;
create trigger check_forward_primary_beta_insert before insert on public.permanent_daily_issued_puzzles
for each row execute function public.guard_forward_primary_beta_insert();
