-- Service-only synchronization for the original primary. Install after the seal migration.
-- All writers take a transaction-scoped lock keyed by calendar date, including
-- absent-row inserts. Never wait behind a tuple lock for the advisory lock:
-- a retryable conflict rolls back the writer instead of inverting lock order.
create function public.guard_original_primary_date() returns trigger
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
revoke all on function public.guard_original_primary_date() from public,anon,authenticated,service_role;
create trigger a_guard_original_primary_date before insert or update or delete
on public.daily_editorial_puzzles for each row execute function public.guard_original_primary_date();

-- A VOLATILE, READ COMMITTED function gets a fresh snapshot for the separate
-- SELECT *after* the lock wait. A STABLE function would reuse the stale snapshot.
-- No staged receipt is joined. No future date is exposed, even to the caller.
create function public.read_authoritative_original_primary(p_date date) returns jsonb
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
  select jsonb_build_object('editorial',to_jsonb(e),'receipt',to_jsonb(s),'observed_at',observed)
    into result
    from (select p_date as puzzle_date) d
    left join public.daily_editorial_puzzles e on e.puzzle_date=d.puzzle_date
    left join public.original_primary_snapshots s on s.puzzle_date=e.sealed_snapshot_date;
  return result;
end $$;
revoke all on function public.read_authoritative_original_primary(date) from public,anon,authenticated,service_role;
grant execute on function public.read_authoritative_original_primary(date) to service_role;
do $$
declare r text; t regclass;
begin
  foreach t in array array['public.daily_editorial_puzzles'::regclass,
                           'public.original_primary_snapshots'::regclass] loop
    if not exists (select 1 from pg_class where oid=t and relrowsecurity
      and relowner=(select oid from pg_roles where rolname=current_user))
      then raise exception 'Unexpected primary table ownership or RLS'; end if;
    foreach r in array array['anon','authenticated','service_role'] loop
      if pg_has_role(r,current_user,'MEMBER')
        or exists(select 1 from pg_roles where rolname=r and rolsuper)
        then raise exception 'Unexpected privileged primary role'; end if;
    end loop;
    foreach r in array array['anon','authenticated'] loop
      if has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        or has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES')
        then raise exception 'Unexpected public primary table privilege'; end if;
    end loop;
  end loop;
  foreach r in array array['anon','authenticated','service_role'] loop
    if has_function_privilege(r,'public.guard_original_primary_date()','execute')
      then raise exception 'Unexpected primary fence privilege'; end if;
  end loop;
  if not has_function_privilege('service_role','public.read_authoritative_original_primary(date)','execute')
    or has_function_privilege('anon','public.read_authoritative_original_primary(date)','execute')
    or has_function_privilege('authenticated','public.read_authoritative_original_primary(date)','execute')
    or has_table_privilege('service_role','public.daily_editorial_puzzles','TRUNCATE,TRIGGER')
    or has_column_privilege('service_role','public.daily_editorial_puzzles','sealed_snapshot_date','update')
    or has_table_privilege('service_role','public.original_primary_snapshots','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    or has_any_column_privilege('service_role','public.original_primary_snapshots','UPDATE,REFERENCES')
    or has_column_privilege('service_role','public.original_primary_snapshots','issued_at','INSERT')
    or not has_table_privilege('service_role','public.original_primary_snapshots','SELECT')
    or not has_table_privilege('service_role','public.daily_editorial_puzzles','SELECT')
  then raise exception 'Unexpected primary reader privileges'; end if;
end $$;
