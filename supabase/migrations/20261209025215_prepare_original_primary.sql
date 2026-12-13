-- Owner-approved prepare-on-schedule contract. Additive; existing policy remains
-- in release mode until a compatible application and future cutoff are approved.
-- No scheduler, backfill, public grant, or hosted activation.
alter table private.original_primary_release_policy
  add column release_mode text not null default 'release'
  check (release_mode in ('release','prepared')),
  add constraint prepared_primary_requires_cutoff
  check (release_mode <> 'prepared' or required_from is not null);

alter table public.daily_editorial_puzzles add column prepared_snapshot jsonb;
-- The existing trusted editorial writer owns this single revision-bound payload.
-- No browser role may read it; the database, not the caller, stamps preparedAt.
grant update (prepared_snapshot) on public.daily_editorial_puzzles to service_role;

create function public.original_primary_prepared_cutoff() returns date
language sql volatile security definer set search_path = '' as $$
  select required_from from private.original_primary_release_policy
    where singleton and release_mode='prepared'
$$;
revoke all on function public.original_primary_prepared_cutoff() from public,anon,authenticated,service_role;
grant execute on function public.original_primary_prepared_cutoff() to service_role;

-- Reuse the existing coherent reader's date lock and read-time admission.
-- The old reader ignores prepared_from and cannot mint a receipt for prepared dates.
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
  select jsonb_build_object('editorial',to_jsonb(e),'receipt',to_jsonb(s),'observed_at',observed,
    'required_from',public.original_primary_release_cutoff(),
    'prepared_from',public.original_primary_prepared_cutoff())
    into result
    from (select p_date as puzzle_date) d
    left join public.daily_editorial_puzzles e on e.puzzle_date=d.puzzle_date
    left join public.original_primary_snapshots s on s.puzzle_date=e.sealed_snapshot_date;
  return result;
end $$;

-- The existing a_guard_original_primary_date trigger runs first and owns the
-- date-scoped writer lock. The normal revision CAS remains in the repository.
-- Validate the complete private payload against the *new* editorial tuple.
-- The trusted server still computes canonical identity and clue values.
create function public.guard_prepared_primary() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare cutoff date; today date; observed timestamptz; s jsonb; clues jsonb;
begin
  cutoff := public.original_primary_prepared_cutoff();
  observed := clock_timestamp();
  today := (observed at time zone 'America/Los_Angeles')::date;
  if tg_op <> 'INSERT' and old.prepared_snapshot is not null then
    if old.puzzle_date <= today then
      raise exception 'Prepared primary is immutable after release' using errcode='22023';
    end if;
    if cutoff is null or old.puzzle_date < cutoff then
      raise exception 'Prepared primary policy mismatch' using errcode='22023';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if cutoff is null or new.puzzle_date < cutoff then
    if new.prepared_snapshot is not null then
      raise exception 'Prepared primary policy mismatch' using errcode='22023';
    end if;
    return new;
  end if;
  if new.puzzle_date <= today then
    raise exception 'Prepared primary date has rolled over' using errcode='22023';
  end if;
  if tg_op = 'UPDATE' and (new.puzzle_date is distinct from old.puzzle_date
    or new.revision::bigint <> old.revision::bigint + 1) then
    raise exception 'Prepared primary revision conflict' using errcode='40001';
  end if;
  if new.sealed_snapshot_date is not null or exists (
    select 1 from public.original_primary_snapshots where puzzle_date=new.puzzle_date
  ) then raise exception 'Prepared primary conflicts with original receipt' using errcode='22023'; end if;
  if new.status='draft' and new.prepared_snapshot is null then return new; end if;
  s := new.prepared_snapshot;
  clues := s->'clueSnapshot';
  if new.status <> 'scheduled' or new.version <> 1 or new.lineup_contract_version <> 1
    or new.id <> 'daily-' || new.puzzle_date::text || '-v1'
    or jsonb_typeof(s) is distinct from 'object'
    or (s-array['schemaVersion','puzzleId','puzzleDate','puzzleNumber','editorialRevision','rulesetVersion','clueSnapshot','preparedAt']) <> '{}'::jsonb
    or s->'schemaVersion' is distinct from '1'::jsonb
    or jsonb_typeof(s->'puzzleId') is distinct from 'string'
    or s->>'puzzleId' !~ '^daily-[0-9]{4}-[0-9]{2}-[0-9]{2}-editorial-[0-9a-f]{8}$'
    or split_part(s->>'puzzleId','-editorial-',1) is distinct from ('daily-'||new.puzzle_date::text)
    or s->'puzzleDate' is distinct from to_jsonb(new.puzzle_date)
    or s->'puzzleNumber' is distinct from to_jsonb(new.puzzle_number)
    or s->'editorialRevision' is distinct from to_jsonb(new.revision)
    or s->'rulesetVersion' is distinct from '"points-v4"'::jsonb
    or jsonb_typeof(clues) is distinct from 'object'
    or (clues-array['schemaVersion','hintLayout','pitches']) <> '{}'::jsonb
    or clues->'schemaVersion' is distinct from '1'::jsonb
    or jsonb_typeof(clues->'hintLayout') is distinct from 'array'
    or jsonb_typeof(clues->'pitches') is distinct from 'array'
    then raise exception 'Prepared primary snapshot mismatch' using errcode='22023'; end if;
  if jsonb_array_length(clues->'hintLayout')<>4 or jsonb_array_length(clues->'pitches')<>9
    or exists(select 1 from jsonb_array_elements(clues->'hintLayout') with ordinality h(v,n)
      where jsonb_typeof(v) is distinct from 'object'
        or (v-array['slot','hintType','displayLabel']) <> '{}'::jsonb
        or v->'slot' is distinct from to_jsonb(n)
        or jsonb_typeof(v->'hintType') is distinct from 'string'
        or v->>'hintType' not in ('main_decade','teams','position','stats')
        or jsonb_typeof(v->'displayLabel') is distinct from 'string'
        or btrim(v->>'displayLabel')='')
    or (select count(distinct v->>'hintType') from jsonb_array_elements(clues->'hintLayout') h(v))<>4
    or exists(select 1 from jsonb_array_elements(clues->'pitches') with ordinality p(v,n)
      where jsonb_typeof(v) is distinct from 'object'
        or (v-array['pitchNumber','canonicalPlayerId','initials','hintValues']) <> '{}'::jsonb
        or v->'pitchNumber' is distinct from to_jsonb(n)
        or jsonb_typeof(v->'canonicalPlayerId') is distinct from 'string'
        or btrim(v->>'canonicalPlayerId')=''
        or jsonb_typeof(v->'initials') is distinct from 'string'
        or btrim(v->>'initials')=''
        or case when jsonb_typeof(v->'hintValues')='array' then
          jsonb_array_length(v->'hintValues')<>4
          or exists(select 1 from jsonb_array_elements(v->'hintValues') x(value)
            where jsonb_typeof(value)<>'string' or btrim(value#>>'{}')='')
          else true end)
    or (select jsonb_agg(jsonb_build_array(x->'slot',x->'canonicalPlayerId') order by (x->>'slot')::int)
          from jsonb_array_elements(new.selections) x) is distinct from
       (select jsonb_agg(jsonb_build_array(v->'pitchNumber',v->'canonicalPlayerId') order by n)
          from jsonb_array_elements(clues->'pitches') with ordinality p(v,n))
    then raise exception 'Prepared primary clue mismatch' using errcode='22023'; end if;
  new.prepared_snapshot := jsonb_set(s,'{preparedAt}',to_jsonb(observed),true);
  return new;
end $$;
revoke all on function public.guard_prepared_primary() from public,anon,authenticated,service_role;
create trigger b_guard_prepared_primary before insert or update or delete
on public.daily_editorial_puzzles for each row execute function public.guard_prepared_primary();

-- Preserve the old deferred cutoff fence and independently check prepared
-- tuples at the last ordinary PostgREST transaction validation, even if an
-- owner misconfigures the policy. Do not assert physical WAL commit timing.
create function public.guard_prepared_primary_commit() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare today date; cutoff date;
begin
  cutoff := public.original_primary_prepared_cutoff();
  today := (clock_timestamp() at time zone 'America/Los_Angeles')::date;
  if tg_op <> 'INSERT' and old.prepared_snapshot is not null
    and (old.puzzle_date <= today or cutoff is null or old.puzzle_date < cutoff)
    then raise exception 'Prepared primary commit boundary' using errcode='22023'; end if;
  if tg_op <> 'DELETE' then
    if new.prepared_snapshot is not null
      and (new.puzzle_date <= today or cutoff is null or new.puzzle_date < cutoff)
      then raise exception 'Prepared primary commit boundary' using errcode='22023'; end if;
    if cutoff is not null and new.puzzle_date >= cutoff
      and (new.puzzle_date <= today or
        (new.status='scheduled' and new.prepared_snapshot is null))
      then raise exception 'Prepared primary commit boundary' using errcode='22023'; end if;
  end if;
  return null;
end $$;
revoke all on function public.guard_prepared_primary_commit() from public,anon,authenticated,service_role;
create constraint trigger check_prepared_primary_commit
after insert or update or delete on public.daily_editorial_puzzles
deferrable initially deferred for each row execute function public.guard_prepared_primary_commit();

-- Prevent the old scheduler/first-play and explicit seal paths from creating
-- a second source for a prepared date. This also covers direct staging inserts.
create function public.guard_prepared_primary_receipt() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.puzzle_date >= public.original_primary_prepared_cutoff()
    then raise exception 'Prepared primary cannot create a release receipt' using errcode='22023'; end if;
  return new;
end $$;
revoke all on function public.guard_prepared_primary_receipt() from public,anon,authenticated,service_role;
create trigger a_guard_prepared_primary_receipt before insert on public.original_primary_snapshots
for each row execute function public.guard_prepared_primary_receipt();

-- Verify effective ACLs, not just direct grants.
do $$ declare r text;
begin
  foreach r in array array['anon','authenticated'] loop
    if has_any_column_privilege(r,'public.daily_editorial_puzzles','SELECT,INSERT,UPDATE,REFERENCES')
      or has_table_privilege(r,'public.daily_editorial_puzzles','DELETE,TRUNCATE,TRIGGER')
      or has_function_privilege(r,'public.original_primary_prepared_cutoff()','execute')
    then raise exception 'Unexpected prepared primary browser privilege'; end if;
  end loop;
  if not has_column_privilege('service_role','public.daily_editorial_puzzles','prepared_snapshot','UPDATE')
    or has_column_privilege('service_role','public.daily_editorial_puzzles','sealed_snapshot_date','UPDATE')
    or has_any_column_privilege('service_role','private.original_primary_release_policy','INSERT,UPDATE')
    or has_table_privilege('service_role','private.original_primary_release_policy','DELETE,TRUNCATE,TRIGGER')
    or has_table_privilege('service_role','public.original_primary_snapshots','UPDATE,DELETE,TRUNCATE,TRIGGER')
  then raise exception 'Unexpected prepared primary service privilege'; end if;
end $$;
