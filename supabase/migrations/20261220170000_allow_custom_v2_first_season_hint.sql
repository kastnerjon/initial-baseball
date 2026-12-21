-- Add a source-backed clue category to the private v2 snapshot validator.
-- Existing four-slot snapshots, table shape, immutability and grants are preserved.
-- Deploy a compatible reader before enabling issuance of the fifth category.
create or replace function public.custom_lineup_v2_issued_shape_valid(
  p_canonical_player_ids jsonb,
  p_clue_snapshot jsonb
)
returns boolean
language plpgsql
immutable
strict
security invoker
set search_path = ''
as $function$
declare
  v_count integer;
  v_slot integer;
  v_hint_index integer;
  v_id text;
  v_hint_type text;
  v_hint jsonb;
  v_pitch jsonb;
  v_value jsonb;
  v_seen_ids text[] := array[]::text[];
  v_seen_hint_types text[] := array[]::text[];
begin
  if jsonb_typeof(p_canonical_player_ids) is distinct from 'array'
    or jsonb_typeof(p_clue_snapshot) is distinct from 'object' then
    return false;
  end if;

  v_count := jsonb_array_length(p_canonical_player_ids);
  if v_count not between 1 and 10
    or jsonb_typeof(p_clue_snapshot -> 'schemaVersion') is distinct from 'number'
    or (p_clue_snapshot ->> 'schemaVersion')::numeric <> 1
    or jsonb_typeof(p_clue_snapshot -> 'hintLayout') is distinct from 'array'
    or jsonb_array_length(p_clue_snapshot -> 'hintLayout') <> 4
    or jsonb_typeof(p_clue_snapshot -> 'pitches') is distinct from 'array'
    or jsonb_array_length(p_clue_snapshot -> 'pitches') <> v_count then
    return false;
  end if;

  -- The fifth category is selectable within the same four frozen slots.
  for v_slot in 0..3 loop
    v_hint := p_clue_snapshot -> 'hintLayout' -> v_slot;
    if jsonb_typeof(v_hint) is distinct from 'object'
      or jsonb_typeof(v_hint -> 'slot') is distinct from 'number'
      or (v_hint ->> 'slot')::numeric <> v_slot + 1
      or jsonb_typeof(v_hint -> 'hintType') is distinct from 'string'
      or jsonb_typeof(v_hint -> 'displayLabel') is distinct from 'string'
      or length(btrim(v_hint ->> 'displayLabel')) = 0 then
      return false;
    end if;
    v_hint_type := v_hint ->> 'hintType';
    if v_hint_type not in ('main_decade', 'teams', 'position', 'stats', 'debut_year')
      or v_hint_type = any(v_seen_hint_types) then
      return false;
    end if;
    v_seen_hint_types := array_append(v_seen_hint_types, v_hint_type);
  end loop;

  -- Each future clue pitch must match the exact canonical batting order.
  for v_slot in 0..v_count-1 loop
    v_value := p_canonical_player_ids -> v_slot;
    if jsonb_typeof(v_value) is distinct from 'string' then
      return false;
    end if;
    v_id := p_canonical_player_ids ->> v_slot;
    if length(v_id) not between 1 and 200
      or btrim(v_id) <> v_id
      or v_id = any(v_seen_ids) then
      return false;
    end if;
    v_seen_ids := array_append(v_seen_ids, v_id);

    v_pitch := p_clue_snapshot -> 'pitches' -> v_slot;
    if jsonb_typeof(v_pitch) is distinct from 'object'
      or jsonb_typeof(v_pitch -> 'pitchNumber') is distinct from 'number'
      or (v_pitch ->> 'pitchNumber')::numeric <> v_slot + 1
      or jsonb_typeof(v_pitch -> 'canonicalPlayerId') is distinct from 'string'
      or v_pitch ->> 'canonicalPlayerId' <> v_id
      or jsonb_typeof(v_pitch -> 'initials') is distinct from 'string'
      or length(btrim(v_pitch ->> 'initials')) = 0
      or jsonb_typeof(v_pitch -> 'hintValues') is distinct from 'array'
      or jsonb_array_length(v_pitch -> 'hintValues') <> 4 then
      return false;
    end if;

    for v_hint_index in 0..3 loop
      v_value := v_pitch -> 'hintValues' -> v_hint_index;
      if jsonb_typeof(v_value) is distinct from 'string'
        or length(btrim(v_pitch -> 'hintValues' ->> v_hint_index)) = 0
        or (v_pitch -> 'hintValues' ->> v_hint_index)
          in ('Unknown', 'Teams unavailable', 'Stats unavailable') then
        return false;
      end if;
      if v_seen_hint_types[v_hint_index + 1] = 'debut_year'
        and (v_value #>> '{}') !~ '^(18|19|20|21)[0-9]{2}$' then
        return false;
      end if;
    end loop;
  end loop;

  return true;
end;
$function$;
