CREATE OR REPLACE FUNCTION public.finish_primary_daily_schedule(p_lease uuid, p_record jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare item private.daily_batch_items%rowtype; rec public.daily_editorial_puzzles%rowtype;
  recovery boolean;
  ids jsonb; expected_selections jsonb;
begin
  select * into item from private.daily_batch_items where lease=p_lease
    and kind='primary' and primary_record_id is null and approved_at is not null
    and lease_until>clock_timestamp() for update;
  if not found then return false; end if;
  rec := jsonb_populate_record(null::public.daily_editorial_puzzles,p_record);
  recovery := coalesce(rec.puzzle_date = date '2026-12-27'
    and rec.revision = 1 and rec.prepared_snapshot is not null
    and item.reviewed->>'preparedDigest' ~ '^[0-9a-f]{64}$'
    and (item.approved_at at time zone 'America/Los_Angeles')::date = rec.puzzle_date
    and not (item.requested ? 'expectedRevision'), false);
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
    or rec.puzzle_date < (clock_timestamp() at time zone 'America/Los_Angeles')::date + (case when recovery then 0 else 1 end)
    then raise exception 'Primary review mismatch'; end if;
  if recovery then perform set_config('ib.dec27_recovery_lease',p_lease::text,true); end if;
  insert into public.daily_editorial_puzzles select (rec).* on conflict do nothing;
  if not found then raise exception 'Primary date already exists'; end if;
  if recovery then perform set_config('ib.dec27_recovery_lease','',true); end if;
  -- Recheck after a possible unique-index wait; raise rolls back the insert.
  if rec.puzzle_date < (clock_timestamp() at time zone 'America/Los_Angeles')::date + (case when recovery then 0 else 1 end)
    or item.lease_until <= clock_timestamp() then raise exception 'Primary lease or date expired'; end if;
  update private.daily_batch_items set primary_record_id=rec.id,lease=null,lease_until=null,needs_attention=false
    where batch=item.batch and position=item.position;
  return true;
end $function$
;

CREATE OR REPLACE FUNCTION public.guard_prepared_primary()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
    -- A local setting alone is never authority. Check the active approved private lease.
    if tg_op = 'INSERT' and today = date '2026-12-27' and new.puzzle_date = today
        and new.status = 'scheduled' and new.revision = 1 and new.prepared_snapshot is not null
        and current_user = 'postgres' then
      if not exists (select 1 from private.daily_batch_items b
          where b.lease::text = current_setting('ib.dec27_recovery_lease',true)
            and b.kind='primary' and b.primary_record_id is null and b.lease_until > observed
            and b.approved_at is not null and b.reviewed->>'recordId'=new.id
            and b.reviewed->>'puzzleDate'='2026-12-27'
            and b.requested->'canonicalPlayerIds' = (select jsonb_agg(x->'canonicalPlayerId' order by n)
              from jsonb_array_elements(new.selections) with ordinality t(x,n))) then
        raise exception 'Missing approved recovery' using errcode='22023';
      end if;
    else
    raise exception 'Prepared primary date has rolled over' using errcode='22023';
  end if;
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
end $function$
;

CREATE OR REPLACE FUNCTION public.guard_prepared_primary_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare today date; cutoff date;
begin
  cutoff := public.original_primary_prepared_cutoff();
  today := (clock_timestamp() at time zone 'America/Los_Angeles')::date;
  if tg_op <> 'INSERT' and old.prepared_snapshot is not null
    and (old.puzzle_date <= today or cutoff is null or old.puzzle_date < cutoff)
    then raise exception 'Prepared primary commit boundary' using errcode='22023'; end if;
  -- Only the verified insert may commit on the same Pacific day. A midnight wait still fails.
  if tg_op = 'INSERT' and today = date '2026-12-27' and new.puzzle_date = today
    and new.status='scheduled' and new.revision=1 and cutoff <= today
    and ((new.prepared_snapshot->>'preparedAt')::timestamptz at time zone 'America/Los_Angeles')::date=today
    then return null; end if;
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
end $function$
;

CREATE OR REPLACE FUNCTION public.guard_original_primary_date()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
    -- The subsequent prepared guard checks the private lease and roster.
    if today=date '2026-12-27' and new.puzzle_date=today and new.status='scheduled'
      and new.revision=1 and new.prepared_snapshot is not null and current_user='postgres'
      and public.original_primary_prepared_cutoff() <= today
      and nullif(current_setting('ib.dec27_recovery_lease',true),'') is not null then return new; end if;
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
end $function$
;
CREATE OR REPLACE FUNCTION public.guard_forward_primary_release_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  -- The approved insert must pass both immediate and deferred date checks.
  if tg_op='INSERT' and today=date '2026-12-27' and new.puzzle_date=today and new.status='scheduled'
    and new.revision=1 and public.original_primary_prepared_cutoff() <= today
    and ((new.prepared_snapshot->>'preparedAt')::timestamptz at time zone 'America/Los_Angeles')::date=today
    then return null; end if;
  for d in select distinct v from unnest(array[
    case when tg_op <> 'INSERT' then old.puzzle_date end,
    case when tg_op <> 'DELETE' then new.puzzle_date end]) v
    where v is not null
  loop
    if d >= start_date and d <= today
    then raise exception 'Permanent primary release boundary' using errcode='22023'; end if;
  end loop;
  return null;
end $function$
;
