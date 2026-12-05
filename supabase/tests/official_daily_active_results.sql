-- Disposable/isolated QA only. Roll back all synthetic rows.
BEGIN;
DO $permissions$
BEGIN
 IF has_function_privilege('anon','public.advance_official_daily_active_results(text,text,uuid,text,text,jsonb,jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','public.advance_official_daily_active_results(text,text,uuid,text,text,jsonb,jsonb)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.advance_official_daily_active_results(text,text,uuid,text,text,jsonb,jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'Unsafe active-result grants'; END IF;
END $permissions$;
SET LOCAL ROLE service_role;
DO $checks$
DECLARE
  v_day date := (clock_timestamp() AT TIME ZONE 'America/Los_Angeles')::date;
  v_id text := 'daily-ed-v1-' || gen_random_uuid()::text;
  v_sibling text := 'daily-ed-v1-' || gen_random_uuid()::text;
  v_attempt uuid;
  v_other uuid;
  v_digest text := repeat('a',64);
  v_a text := 'official-daily-competitive-proof-v1.first';
  v_b text := 'official-daily-competitive-proof-v1.second';
  v_c text := 'official-daily-competitive-proof-v1.third';
  v_facts jsonb;
  v_rows jsonb;
  v_completion jsonb;
  v_snapshot jsonb := '{"schemaVersion":1,"hintLayout":[1,2,3,4],"pitches":[1,2,3,4,5,6,7,8,9]}'::jsonb;
  v_outcome text;
  v_rev bigint;
  v_i integer;
  v_expected text;
  v_next text;
BEGIN
 INSERT INTO public.official_daily_publications
 (puzzle_id,puzzle_date,puzzle_number,edition_key,edition_number,title,schema_version,ruleset_version,clue_snapshot)
 VALUES (v_id,v_day,12345,'qa-active-a',4001,'QA active A',1,'points-v4',v_snapshot),
 (v_sibling,v_day,12345,'qa-active-b',4002,'QA active B',1,'points-v4',v_snapshot);
 SELECT s.attempt_id INTO v_attempt FROM public.reserve_official_daily_attempt(v_id,v_digest) s;
 SELECT s.attempt_id INTO v_other FROM public.reserve_official_daily_attempt(v_sibling,v_digest) s;
 PERFORM public.initialize_official_daily_progression(v_id,v_digest,v_attempt,v_a);
 PERFORM public.initialize_official_daily_progression(v_sibling,v_digest,v_other,v_a);
 SELECT jsonb_agg(jsonb_build_object('pitchNumber',n,'initials','AB','outcome','K',
    'hintsRevealed',4,'wrongGuesses',3,'resolution','strikeout') ORDER BY n),
    jsonb_agg(jsonb_build_object('attempt_id',v_attempt::text,'schema_version',1,'puzzle_id',v_id,
    'puzzle_date',v_day::text,'puzzle_number',12345,'ruleset_version','points-v4','pitch_number',n,
    'initials','AB','outcome','K','hints_revealed',4,'wrong_guesses',3,'resolution','strikeout','awarded_points',0.5) ORDER BY n)
 INTO v_facts,v_rows FROM generate_series(1,9) n;
 -- Nonterminal wrong guess: no result yet.
 SELECT s.outcome INTO v_outcome FROM public.advance_official_daily_active_results(
   v_id,v_digest,v_attempt,v_a,v_b,'[]','[]') s;
 IF v_outcome <> 'advanced' THEN RAISE EXCEPTION 'Wrong guess did not advance'; END IF;
 -- Invalid insert must roll back the CAS.
 BEGIN
 PERFORM public.advance_official_daily_active_results(v_id,v_digest,v_attempt,v_b,v_c,
   jsonb_build_array(v_facts->0),jsonb_build_array(jsonb_set(v_rows->0,'{awarded_points}','99')));
 RAISE EXCEPTION 'Invalid row accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF (SELECT revision FROM public.official_daily_attempt_states WHERE attempt_id=v_attempt) <> 1
 OR EXISTS (SELECT 1 FROM public.daily_at_bat_results WHERE attempt_id=v_attempt::text)
 THEN RAISE EXCEPTION 'Failed row did not roll back CAS'; END IF;
 SELECT s.outcome,s.revision INTO v_outcome,v_rev FROM public.advance_official_daily_active_results(
   v_id,v_digest,v_attempt,v_b,v_c,jsonb_build_array(v_facts->0),jsonb_build_array(v_rows->0)) s;
 IF v_outcome <> 'advanced' OR v_rev <> 2 THEN RAISE EXCEPTION 'Active terminal not admitted'; END IF;
 IF (SELECT sum(result_count) FROM public.daily_nine_at_bat_score_buckets_v2(v_id,v_day,12345,'points-v4',1::smallint,NULL)) IS DISTINCT FROM 1::numeric
 OR EXISTS (SELECT 1 FROM public.daily_nine_at_bat_score_buckets_v2(v_id,v_day,12345,'points-v4',1::smallint,v_attempt::text))
 OR EXISTS (SELECT 1 FROM public.daily_nine_at_bat_score_buckets_v2(v_sibling,v_day,12345,'points-v4',1::smallint,NULL))
 OR EXISTS (SELECT 1 FROM public.daily_completed_results WHERE puzzle_id=v_id)
 THEN RAISE EXCEPTION 'Active population or cohort isolation failed'; END IF;
 SELECT s.outcome,s.revision INTO v_outcome,v_rev FROM public.advance_official_daily_active_results(
   v_id,v_digest,v_attempt,v_b,v_c,jsonb_build_array(v_facts->0),jsonb_build_array(v_rows->0)) s;
 IF v_outcome <> 'existing' OR v_rev <> 2 THEN RAISE EXCEPTION 'Retry duplicated progression'; END IF;
 BEGIN
 PERFORM public.advance_official_daily_active_results(v_id,v_digest,v_attempt,v_b,v_c,
   jsonb_build_array(v_facts->0),jsonb_build_array(jsonb_set(v_rows->0,'{awarded_points}','1')));
 RAISE EXCEPTION 'Changed score accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 SELECT s.outcome INTO v_outcome FROM public.advance_official_daily_active_results(
   v_id,v_digest,v_attempt,v_b,v_a,jsonb_build_array(v_facts->0),jsonb_build_array(v_rows->0)) s;
 IF v_outcome <> 'conflict' THEN RAISE EXCEPTION 'Stale fork admitted'; END IF;
 BEGIN
 PERFORM public.advance_official_daily_active_results(v_sibling,v_digest,v_other,v_a,v_b,
   jsonb_build_array(v_facts->0),jsonb_build_array(v_rows->0));
 RAISE EXCEPTION 'Sibling row accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF (SELECT revision FROM public.official_daily_attempt_states WHERE attempt_id=v_other) <> 0
 THEN RAISE EXCEPTION 'Sibling CAS not rolled back'; END IF;
 -- Simulate a previously accepted legacy active prefix: next verified action reconciles it.
 v_expected:=v_c; v_next:='official-daily-competitive-proof-v1.legacy';
 PERFORM public.advance_official_daily_progression(v_id,v_digest,v_attempt,v_expected,v_next,
   jsonb_build_array(v_facts->0,v_facts->1),false);
 v_expected:=v_next;
 FOR v_i IN 3..8 LOOP
   v_next:='official-daily-competitive-proof-v1.step'||v_i::text;
   PERFORM public.advance_official_daily_active_results(v_id,v_digest,v_attempt,v_expected,v_next,
     (SELECT jsonb_agg(value ORDER BY ordinality) FROM jsonb_array_elements(v_facts) WITH ORDINALITY WHERE ordinality<=v_i),
     (SELECT jsonb_agg(value ORDER BY ordinality) FROM jsonb_array_elements(v_rows) WITH ORDINALITY WHERE ordinality<=v_i));
   IF (SELECT count(*) FROM public.daily_at_bat_results WHERE attempt_id=v_attempt::text) <> v_i
   THEN RAISE EXCEPTION 'Prefix reconciliation failed at %',v_i; END IF;
   v_expected:=v_next;
 END LOOP;
 v_completion:=jsonb_build_object('submission_id','official-'||v_id||'-'||v_attempt::text,
 'schema_version',1,'puzzle_id',v_id,'puzzle_date',v_day::text,'puzzle_number',12345,
 'ruleset_version','points-v4','completed_at_bats',v_facts,'summary',jsonb_build_object('points',4.5));
 v_next:='official-daily-competitive-proof-v1.final';
 IF public.advance_and_commit_official_daily_completed_results(v_id,v_digest,v_attempt,v_expected,v_next,v_facts,v_rows,v_completion) <> 'created'
 OR public.advance_and_commit_official_daily_completed_results(v_id,v_digest,v_attempt,v_expected,v_next,v_facts,v_rows,v_completion) <> 'existing'
 THEN RAISE EXCEPTION 'Final writer did not reconcile prefix'; END IF;
 IF (SELECT count(*) FROM public.daily_at_bat_results WHERE attempt_id=v_attempt::text AND awarded_points=0.5) <> 9
 OR (SELECT count(*) FROM public.daily_completed_results WHERE submission_id=v_completion->>'submission_id') <> 1
 THEN RAISE EXCEPTION 'Final result count or scoring mismatch'; END IF;
END $checks$;
ROLLBACK;
