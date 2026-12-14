-- Additive preparation for issuance-bound ranked eligibility.
-- Existing rows and callers remain compatible during reader rollout. A separate
-- cutover must classify every existing row, require a mode on new rows, and
-- grant the ranked issuer only after compatible readers are serving.
alter table public.official_daily_publications
  add column competition_mode text,
  add constraint official_daily_publication_competition_mode
    check (competition_mode in ('legacy-practice', 'ranked'));

-- Keep the v1 contract during reader rollout. This version preserves the
-- row-locking issuance transaction and records ranked eligibility with the
-- frozen publication. Existing classified rows are returned without rewriting.
create function public.issue_official_daily_editorial_draft_v2(
  p_occurrence_id uuid,
  p_expected_revision integer,
  p_clue_snapshot jsonb
) returns table (status text, puzzle_id text)
language plpgsql security invoker set search_path = ''
as $issue$
declare
  v_draft public.official_daily_editorial_drafts%rowtype;
  v_puzzle_id text;
  v_existing public.official_daily_publications%rowtype;
  v_added integer;
begin
  select * into v_draft from public.official_daily_editorial_drafts
   where occurrence_id = p_occurrence_id for update;
  if not found then
    return query select 'not_found'::text, null::text;
    return;
  end if;
  if p_expected_revision is null or p_expected_revision < 0
     or v_draft.revision <> p_expected_revision then
    return query select 'conflict'::text, null::text;
    return;
  end if;
  v_puzzle_id := 'daily-ed-v1-' || v_draft.occurrence_id::text;
  if jsonb_typeof(p_clue_snapshot) is distinct from 'object'
     or jsonb_typeof(p_clue_snapshot -> 'pitches') is distinct from 'array'
     or jsonb_typeof(v_draft.selections) is distinct from 'array' then
    return query select 'conflict'::text, null::text;
    return;
  end if;
  if jsonb_array_length(p_clue_snapshot -> 'pitches') <> 9
     or jsonb_array_length(v_draft.selections) <> 9 then
    return query select 'conflict'::text, null::text;
    return;
  end if;
  if exists (
    select 1 from
      jsonb_array_elements(v_draft.selections) with ordinality s(selection, slot)
      join jsonb_array_elements(p_clue_snapshot -> 'pitches') with ordinality p(pitch, slot)
      using (slot)
    where jsonb_typeof(s.selection) is distinct from 'object'
       or jsonb_typeof(p.pitch) is distinct from 'object'
       or s.selection ->> 'slot' is distinct from s.slot::text
       or p.pitch ->> 'pitchNumber' is distinct from p.slot::text
       or nullif(btrim(s.selection ->> 'canonicalPlayerId'), '') is null
       or s.selection ->> 'canonicalPlayerId'
          is distinct from p.pitch ->> 'canonicalPlayerId'
  ) or (
    select count(distinct s.selection ->> 'canonicalPlayerId') <> 9
      from jsonb_array_elements(v_draft.selections) as s(selection)
  ) then
    return query select 'conflict'::text, null::text;
    return;
  end if;

  if v_draft.status = 'issued' then
    select * into v_existing from public.official_daily_publications
     where public.official_daily_publications.puzzle_id = v_puzzle_id;
    if found
       and v_existing.puzzle_date = v_draft.puzzle_date
       and v_existing.puzzle_number = v_draft.puzzle_number
       and v_existing.edition_key = v_draft.edition_key
       and v_existing.edition_number = v_draft.edition_number
       and v_existing.title = v_draft.title
       and v_existing.schema_version = 1
       and v_existing.ruleset_version = 'points-v4'
       and v_existing.competition_mode in ('legacy-practice', 'ranked')
       and v_existing.clue_snapshot = p_clue_snapshot then
      return query select 'existing'::text, v_puzzle_id;
      return;
    end if;
    return query select 'conflict'::text, null::text;
    return;
  end if;
  -- Check the live Pacific date after acquiring the draft row lock. Keep
  -- idempotent readback available after release through the branch above.
  if v_draft.status <> 'scheduled' or v_draft.puzzle_date <=
      (pg_catalog.clock_timestamp() at time zone 'America/Los_Angeles')::date then
    return query select 'conflict'::text, null::text;
    return;
  end if;

  insert into public.official_daily_publications
    (puzzle_id, puzzle_date, puzzle_number, edition_key, edition_number,
     title, schema_version, ruleset_version, clue_snapshot, competition_mode)
  values
    (v_puzzle_id, v_draft.puzzle_date, v_draft.puzzle_number,
     v_draft.edition_key, v_draft.edition_number, v_draft.title,
     1, 'points-v4', p_clue_snapshot, 'ranked')
  on conflict do nothing;
  get diagnostics v_added = row_count;
  if v_added <> 1 then
    return query select 'conflict'::text, null::text;
    return;
  end if;
  update public.official_daily_editorial_drafts
     set status = 'issued', issued_at = now()
   where occurrence_id = p_occurrence_id;
  return query select 'created'::text, v_puzzle_id;
end;
$issue$;

revoke all on function public.issue_official_daily_editorial_draft_v2(uuid, integer, jsonb)
  from public, anon, authenticated, service_role;
