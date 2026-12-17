-- Curated navigation configuration only. No publication, score or gameplay writes.
-- The existing private SQL operator owns editing; the web service role may read
-- only the singleton key and ordered references. No automatic initialization.
create table public.featured_lineup_selection (
  singleton boolean primary key default true check (singleton),
  revision integer not null check (revision > 0),
  targets jsonb not null check (
    jsonb_typeof(targets) = 'array' and jsonb_array_length(targets) <= 12
    and octet_length(targets::text) <= 4096
  ),
  updated_at timestamptz not null,
  updated_by text not null check (length(updated_by) between 1 and 128)
);
alter table public.featured_lineup_selection enable row level security;
revoke all on table public.featured_lineup_selection from public, anon, authenticated, service_role;
grant select (singleton, targets) on table public.featured_lineup_selection to service_role;

-- A missing row is uninitialized; a present [] is an intentional clear.
create function private.read_featured_lineup_selection() returns jsonb
language sql stable security invoker set search_path = pg_catalog as $$
  select jsonb_build_object('revision',revision,'targets',targets,
    'updatedAt',updated_at,'updatedBy',updated_by)
  from public.featured_lineup_selection where singleton
$$;

create function private.validate_featured_lineup_policy(p_policy jsonb) returns void
language plpgsql immutable security invoker set search_path = pg_catalog as $$
begin
  if jsonb_typeof(p_policy) is distinct from 'object'
    or not (p_policy ?& array['namedVisible','rankedVisible','originalVisible','requiredFrom','preparedFrom'])
    or p_policy-array['namedVisible','rankedVisible','originalVisible','requiredFrom','preparedFrom'] <> '{}'::jsonb
    or jsonb_typeof(p_policy->'namedVisible') <> 'boolean'
    or jsonb_typeof(p_policy->'rankedVisible') <> 'boolean'
    or jsonb_typeof(p_policy->'originalVisible') <> 'boolean'
    or jsonb_typeof(p_policy->'requiredFrom') not in ('string','null')
    or jsonb_typeof(p_policy->'preparedFrom') not in ('string','null')
    or ((p_policy->>'rankedVisible')::boolean or (p_policy->>'originalVisible')::boolean)
      and not (p_policy->>'namedVisible')::boolean
    or (p_policy->>'requiredFrom' is not null and p_policy->>'requiredFrom' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    or (p_policy->>'preparedFrom' is not null and (p_policy->>'preparedFrom' is distinct from p_policy->>'requiredFrom'))
    then raise exception 'Invalid featured edit policy' using errcode='22023'; end if;
  if p_policy->>'requiredFrom' is not null and
    to_char((p_policy->>'requiredFrom')::date,'YYYY-MM-DD') <> p_policy->>'requiredFrom'
    then raise exception 'Invalid featured edit policy' using errcode='22023'; end if;
end $$;

-- Read-only initialization proposal. The operator verifies actual route
-- admission for this exact candidate, then explicitly commits the array
-- with expected revision 0. New publications do not alter that proposal.
create function private.preview_featured_lineup_default(p_policy jsonb) returns jsonb
language plpgsql volatile security invoker set search_path = pg_catalog as $$
declare observed timestamptz; today date; targets jsonb; default_mode text; current_selection jsonb;
begin
  perform private.validate_featured_lineup_policy(p_policy);
  current_selection := private.read_featured_lineup_selection();
  if current_selection is not null then
    return jsonb_build_object('status','initialized','selection',current_selection);
  end if;
  observed := clock_timestamp();
  today := (observed at time zone 'America/Los_Angeles')::date;
  if (p_policy->>'namedVisible')::boolean then
    select jsonb_build_array(jsonb_build_object('kind','named','puzzleId',puzzle_id,'puzzleDate',puzzle_date)),
      competition_mode into targets, default_mode from public.official_daily_publications
      where puzzle_date <= today and edition_number >= 2 and issued_at <= observed
        and (competition_mode is null or competition_mode='legacy-practice'
          or competition_mode='ranked' and (p_policy->>'rankedVisible')::boolean)
      order by puzzle_date desc, edition_number desc, puzzle_id desc limit 1;
    if found and default_mode is null then
      raise exception 'Featured default eligibility unavailable' using errcode='22023'; end if;
  end if;
  if (clock_timestamp() at time zone 'America/Los_Angeles')::date<>today then
    raise exception 'Featured preview crossed Pacific midnight' using errcode='40001'; end if;
  return jsonb_build_object('status','candidate','expectedRevision',0,'targets',coalesce(targets,'[]'::jsonb));
end $$;

-- Defense in depth for the trusted private operator. Deployment visibility is
-- checked by the operator against the exact serving build before this call;
-- the public web projection independently rechecks actual runtime admission.
-- Never expose this function or its policy arguments to public HTTP callers.
create function private.replace_featured_lineup_selection(
  p_expected_revision integer, p_targets jsonb, p_policy jsonb
) returns jsonb
language plpgsql volatile security invoker set search_path = pg_catalog
set lock_timeout = '5s' as $$
declare
  previous public.featured_lineup_selection%rowtype;
  target jsonb; targets jsonb := p_targets;
  d date; today date; observed timestamptz; id text; kind text;
  coherent jsonb; editorial jsonb; proof jsonb; snapshot jsonb;
  seen text[] := array[]::text[];
begin
  if p_expected_revision is null or p_expected_revision < 0 then
    raise exception 'Invalid expected featured revision' using errcode='22023'; end if;
  perform private.validate_featured_lineup_policy(p_policy);
  -- Serialize absence as well as existing rows. A stale initializer cannot
  -- overwrite a manual selection or a deliberately empty configuration.
  perform pg_advisory_xact_lock(hashtextextended('initial-baseball:featured-lineup-selection',0));
  select * into previous from public.featured_lineup_selection where singleton for update;
  if coalesce(previous.revision,0) <> p_expected_revision then
    return jsonb_build_object('status','conflict','selection',private.read_featured_lineup_selection());
  end if;
  observed := clock_timestamp();
  today := (observed at time zone 'America/Los_Angeles')::date;

  -- No automatic selection during mutation: commit only the exact explicit
  -- proposal. [] is intentional, even before the first selection.
  if jsonb_typeof(targets) is distinct from 'array' then
    raise exception 'Invalid featured selection' using errcode='22023'; end if;
  if jsonb_array_length(targets)>12 or octet_length(targets::text)>4096 then
    raise exception 'Invalid featured selection' using errcode='22023'; end if;
  for target in select value from jsonb_array_elements(targets) loop
    if jsonb_typeof(target) is distinct from 'object'
      or not (target ?& array['kind','puzzleId','puzzleDate'])
      or target-array['kind','puzzleId','puzzleDate'] <> '{}'::jsonb
      or jsonb_typeof(target->'kind') <> 'string'
      or jsonb_typeof(target->'puzzleId') <> 'string'
      or jsonb_typeof(target->'puzzleDate') <> 'string'
      or target->>'puzzleDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      then raise exception 'Invalid featured reference' using errcode='22023'; end if;
    d := (target->>'puzzleDate')::date;
    id := target->>'puzzleId'; kind := target->>'kind';
    if d not between date '0001-01-01' and today or to_char(d,'YYYY-MM-DD') <> target->>'puzzleDate'
      or id=any(seen) then raise exception 'Unavailable or duplicate featured reference' using errcode='22023'; end if;
    seen := array_append(seen,id);
    if kind='named' then
      if not (p_policy->>'namedVisible')::boolean
        or id !~ '^daily-ed-v1-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        or not exists (select 1 from public.official_daily_publications
          where puzzle_id=id and puzzle_date=d and edition_number>=2
            and schema_version=1 and ruleset_version='points-v4' and issued_at<=observed
            and (competition_mode='legacy-practice'
              or competition_mode='ranked' and (p_policy->>'rankedVisible')::boolean))
        then raise exception 'Unavailable featured named edition' using errcode='22023'; end if;
    elsif kind='original-primary' then
      if not (p_policy->>'originalVisible')::boolean or d>=today
        or id !~ ('^daily-'||to_char(d,'YYYY-MM-DD')||'-editorial-[0-9a-f]{8}$')
        then raise exception 'Unavailable featured original' using errcode='22023'; end if;
      -- Existing coherent reader takes the shared date lock. Compare the exact
      -- immutable receipt/prepared tuple, not a date-only catalog membership.
      coherent := public.read_authoritative_original_primary(d);
      editorial := coherent->'editorial'; proof := coherent->'receipt';
      if coherent->>'required_from' is distinct from p_policy->>'requiredFrom'
        or coherent->>'prepared_from' is distinct from p_policy->>'preparedFrom'
        or editorial->>'id' is distinct from 'daily-'||d::text||'-v1'
        or editorial->>'puzzle_date' is distinct from d::text
        or editorial->>'version' is distinct from '1'
        or editorial->>'lineup_contract_version' is distinct from '1'
        or coalesce(editorial->>'status','') not in ('scheduled','published')
        then raise exception 'Unavailable featured original' using errcode='22023'; end if;
      if coherent->>'prepared_from' is not null and d >= (coherent->>'prepared_from')::date then
        snapshot := editorial->'prepared_snapshot';
        if editorial->>'status' <> 'scheduled' or editorial->>'sealed_snapshot_date' is not null
          or proof is distinct from 'null'::jsonb
          or snapshot->>'puzzleId' is distinct from id
          or snapshot->>'puzzleDate' is distinct from d::text
          or snapshot->>'puzzleNumber' is distinct from editorial->>'puzzle_number'
          or snapshot->>'editorialRevision' is distinct from editorial->>'revision'
          or snapshot->>'schemaVersion' is distinct from '1'
          or snapshot->>'rulesetVersion' is distinct from 'points-v4'
          or snapshot->>'preparedAt' is null
          or (snapshot->>'preparedAt')::timestamptz > observed
          or ((snapshot->>'preparedAt')::timestamptz at time zone 'America/Los_Angeles')::date >= d
          then raise exception 'Unavailable featured original' using errcode='22023'; end if;
        snapshot := snapshot->'clueSnapshot';
      else
        if editorial->>'prepared_snapshot' is not null
          or editorial->>'sealed_snapshot_date' is distinct from d::text
          or proof->>'puzzle_id' is distinct from id
          or proof->>'puzzle_date' is distinct from d::text
          or proof->>'puzzle_number' is distinct from editorial->>'puzzle_number'
          or proof->>'ruleset_version' is distinct from 'points-v4'
          or proof->>'editorial_revision' is null
          or (editorial->>'revision')::bigint < (proof->>'editorial_revision')::bigint
            + (case when editorial->>'status'='scheduled' then 1 else 2 end)
          or proof->>'issued_at' is null or (proof->>'issued_at')::timestamptz > observed
          or not (case when proof->>'issuance_mode'='release'
            then ((proof->>'issued_at')::timestamptz at time zone 'America/Los_Angeles')::date=d
            when proof->>'issuance_mode' is null or proof->>'issuance_mode'='advance'
            then ((proof->>'issued_at')::timestamptz at time zone 'America/Los_Angeles')::date<d else false end)
          then raise exception 'Unavailable featured original' using errcode='22023'; end if;
        snapshot := proof->'clue_snapshot';
      end if;
      -- Receipt authority must still agree with its marked immutable roster.
      -- This is not a replacement for the application's full snapshot decoder.
      if snapshot->>'schemaVersion' is distinct from '1'
        or jsonb_typeof(snapshot->'pitches') is distinct from 'array'
        or jsonb_typeof(editorial->'selections') is distinct from 'array'
        then raise exception 'Unavailable featured original' using errcode='22023'; end if;
      if jsonb_array_length(snapshot->'pitches')<>9 or jsonb_array_length(editorial->'selections')<>9
        or (select jsonb_agg(jsonb_build_array(s->'slot',s->'canonicalPlayerId') order by (s->>'slot')::int)
          from jsonb_array_elements(editorial->'selections') s) is distinct from
          (select jsonb_agg(jsonb_build_array(p->'pitchNumber',p->'canonicalPlayerId') order by n)
          from jsonb_array_elements(snapshot->'pitches') with ordinality a(p,n))
        then raise exception 'Unavailable featured original' using errcode='22023'; end if;
    else raise exception 'Unsupported featured reference' using errcode='22023';
    end if;
  end loop;
  if (clock_timestamp() at time zone 'America/Los_Angeles')::date<>today then
    raise exception 'Featured selection crossed Pacific midnight' using errcode='40001'; end if;
  if previous.revision is not null and previous.targets=targets then
    return jsonb_build_object('status','existing','selection',private.read_featured_lineup_selection());
  end if;
  insert into public.featured_lineup_selection(singleton,revision,targets,updated_at,updated_by)
    values(true,p_expected_revision+1,targets,clock_timestamp(),current_user)
    on conflict (singleton) do update set revision=excluded.revision, targets=excluded.targets,
      updated_at=excluded.updated_at,updated_by=excluded.updated_by;
  return jsonb_build_object('status','updated','selection',private.read_featured_lineup_selection());
end $$;

revoke all on function private.read_featured_lineup_selection(),
  private.validate_featured_lineup_policy(jsonb), private.preview_featured_lineup_default(jsonb),
  private.replace_featured_lineup_selection(integer,jsonb,jsonb) from public,anon,authenticated,service_role;

-- Fail installation if a role inherits a wider grant on the new boundary.
do $$
declare role_name text;
begin
  foreach role_name in array array['anon','authenticated','service_role'] loop
    if has_function_privilege(role_name,'private.read_featured_lineup_selection()','execute')
      or has_function_privilege(role_name,'private.replace_featured_lineup_selection(integer,jsonb,jsonb)','execute')
      or has_function_privilege(role_name,'private.preview_featured_lineup_default(jsonb)','execute')
      or has_function_privilege(role_name,'private.validate_featured_lineup_policy(jsonb)','execute')
      or has_any_column_privilege(role_name,'public.featured_lineup_selection','INSERT,UPDATE,REFERENCES')
      or has_table_privilege(role_name,'public.featured_lineup_selection','DELETE,TRUNCATE,TRIGGER')
      or (role_name<>'service_role' and has_any_column_privilege(role_name,'public.featured_lineup_selection','SELECT'))
      then raise exception 'Unexpected featured selection privilege'; end if;
  end loop;
  if not has_column_privilege('service_role','public.featured_lineup_selection','targets','SELECT')
    or not has_column_privilege('service_role','public.featured_lineup_selection','singleton','SELECT')
    or has_column_privilege('service_role','public.featured_lineup_selection','updated_by','SELECT')
    or has_column_privilege('service_role','public.featured_lineup_selection','revision','SELECT')
    or has_column_privilege('service_role','public.featured_lineup_selection','updated_at','SELECT')
    then raise exception 'Unexpected featured selection read privilege'; end if;
end $$;
