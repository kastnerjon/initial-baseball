-- Additive, service-role-only active-at-bat parity. No new public admission.
-- Caller must verify both signed proofs and engine-derive the entire terminal prefix.
-- The existing final writer remains authoritative for nine slots and the summary.
CREATE FUNCTION public.advance_official_daily_active_results(
  p_puzzle_id text, p_browser_key_digest text, p_attempt_id uuid,
  p_expected_token text, p_next_token text,
  p_terminal_at_bats jsonb, p_at_bat_rows jsonb
)
RETURNS TABLE (
  outcome text, attempt_id uuid, puzzle_id text, browser_key_digest text,
  started_at timestamptz, revision bigint, current_progression_token text,
  terminal_at_bats jsonb, status text
)
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = ''
AS $fn$
DECLARE
  v_state record;
  v_pub public.official_daily_publications%ROWTYPE;
  v_row jsonb;
  v_existing jsonb;
  v_len integer;
  v_slot integer;
BEGIN
  IF jsonb_typeof(p_terminal_at_bats) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_at_bat_rows) IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION 'Invalid official Daily active envelope.' USING errcode='22023'; END IF;
  v_len := jsonb_array_length(p_terminal_at_bats);
  IF v_len NOT BETWEEN 0 AND 8 OR jsonb_array_length(p_at_bat_rows) <> v_len
  THEN RAISE EXCEPTION 'Invalid official Daily active prefix.' USING errcode='22023'; END IF;

  -- Existing CAS takes the exact attempt row lock, retained through this RPC.
  -- Conflict returns the winner without inserting anything from the losing branch.
  SELECT s.* INTO v_state FROM public.advance_official_daily_progression(
    p_puzzle_id,p_browser_key_digest,p_attempt_id,p_expected_token,p_next_token,p_terminal_at_bats,false
  ) s;
  IF v_state.outcome NOT IN ('advanced','existing','conflict')
  THEN RAISE EXCEPTION 'Unexpected official Daily CAS result.' USING errcode='55000'; END IF;
  IF v_state.outcome <> 'conflict' THEN
    IF v_state.current_progression_token IS DISTINCT FROM p_next_token
       OR v_state.terminal_at_bats IS DISTINCT FROM p_terminal_at_bats
       OR v_state.status IS DISTINCT FROM 'active'
    THEN RAISE EXCEPTION 'Official Daily active winner mismatch.' USING errcode='22023'; END IF;
    SELECT p.* INTO v_pub FROM public.official_daily_publications p WHERE p.puzzle_id=p_puzzle_id;
    IF NOT FOUND OR v_pub.ruleset_version <> 'points-v4'
    THEN RAISE EXCEPTION 'Unknown official Daily result edition.' USING errcode='22023'; END IF;
    FOR v_slot IN 1..v_len LOOP
      v_row := p_at_bat_rows->(v_slot-1);
      IF jsonb_typeof(v_row) <> 'object'
         OR v_row->>'attempt_id' IS DISTINCT FROM p_attempt_id::text
         OR v_row->>'schema_version' IS DISTINCT FROM '1'
         OR v_row->>'puzzle_id' IS DISTINCT FROM p_puzzle_id
         OR v_row->>'puzzle_date' IS DISTINCT FROM v_pub.puzzle_date::text
         OR v_row->>'puzzle_number' IS DISTINCT FROM v_pub.puzzle_number::text
         OR v_row->>'ruleset_version' IS DISTINCT FROM 'points-v4'
         OR v_row->>'pitch_number' IS DISTINCT FROM v_slot::text
         OR (p_terminal_at_bats->(v_slot-1)->>'pitchNumber') IS DISTINCT FROM v_slot::text
         OR (v_row->'initials') IS DISTINCT FROM
            (p_terminal_at_bats->(v_slot-1)->'initials')
         OR (v_row->'outcome') IS DISTINCT FROM
            (p_terminal_at_bats->(v_slot-1)->'outcome')
         OR (v_row->'hints_revealed') IS DISTINCT FROM
            (p_terminal_at_bats->(v_slot-1)->'hintsRevealed')
         OR (v_row->'wrong_guesses') IS DISTINCT FROM
            (p_terminal_at_bats->(v_slot-1)->'wrongGuesses')
         OR (v_row->'resolution') IS DISTINCT FROM
            (p_terminal_at_bats->(v_slot-1)->'resolution')
      THEN
        RAISE EXCEPTION 'Official Daily terminal fact mismatch.' USING errcode='22023';
      END IF;
      INSERT INTO public.daily_at_bat_results (
        attempt_id,schema_version,puzzle_id,puzzle_date,puzzle_number,
        ruleset_version,pitch_number,initials,outcome,hints_revealed,
        wrong_guesses,resolution,awarded_points
      ) VALUES (
        v_row->>'attempt_id',(v_row->>'schema_version')::smallint,
        v_row->>'puzzle_id',(v_row->>'puzzle_date')::date,
        (v_row->>'puzzle_number')::integer,v_row->>'ruleset_version',
        (v_row->>'pitch_number')::smallint,v_row->>'initials',v_row->>'outcome',
        (v_row->>'hints_revealed')::smallint,(v_row->>'wrong_guesses')::smallint,
        v_row->>'resolution',(v_row->>'awarded_points')::numeric(4,1)
      ) ON CONFLICT ON CONSTRAINT daily_at_bat_results_pkey DO NOTHING;
      SELECT to_jsonb(r) - 'created_at' INTO v_existing FROM public.daily_at_bat_results r
        WHERE r.attempt_id=p_attempt_id::text AND r.puzzle_id=p_puzzle_id
          AND ruleset_version='points-v4' AND pitch_number=v_slot;
      IF v_existing IS DISTINCT FROM v_row THEN
        RAISE EXCEPTION 'Conflicting official Daily at-bat result.' USING errcode='23505';
      END IF;
    END LOOP;
    IF (SELECT count(*) FROM public.daily_at_bat_results r
        WHERE r.attempt_id=p_attempt_id::text AND r.puzzle_id=p_puzzle_id
          AND r.ruleset_version='points-v4') <> v_len
    THEN RAISE EXCEPTION 'Unexpected official Daily at-bat prefix.' USING errcode='23505'; END IF;
  END IF;
  RETURN QUERY SELECT v_state.outcome,v_state.attempt_id,v_state.puzzle_id,v_state.browser_key_digest,
    v_state.started_at,v_state.revision,v_state.current_progression_token,v_state.terminal_at_bats,v_state.status;
END;
$fn$;
REVOKE ALL ON FUNCTION public.advance_official_daily_active_results(text,text,uuid,text,text,jsonb,jsonb)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.advance_official_daily_active_results(text,text,uuid,text,text,jsonb,jsonb)
  TO service_role;
COMMENT ON FUNCTION public.advance_official_daily_active_results(text,text,uuid,text,text,jsonb,jsonb) IS
  'Service-only nonfinal signed CAS plus immutable engine-derived terminal prefix; failed writes roll back CAS, exact retries reconcile existing rows.';
