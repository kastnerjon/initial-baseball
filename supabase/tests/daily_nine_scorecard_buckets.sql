-- Isolated QA only. Compare every saved cohort with and without each participant.
begin;
set local role service_role;
do $test$
declare
  fn regprocedure := 'public.daily_nine_scorecard_buckets_v1(text,date,integer,text,text)'::regprocedure;
  cases bigint;
  buckets bigint;
  differences bigint;
begin
  if has_function_privilege('anon',fn,'execute') or has_function_privilege('authenticated',fn,'execute')
    or not has_function_privilege('service_role',fn,'execute')
    or not exists (select 1 from pg_proc where oid=fn and not prosecdef and provolatile='s')
  then raise exception 'Unexpected scorecard privileges'; end if;

  if exists (select 1 from public.daily_nine_scorecard_buckets_v1('missing',date '2026-01-01',-1,'points-v4',null))
  then raise exception 'Expected empty cohort'; end if;

  with keys as (
    select distinct puzzle_id, puzzle_date, puzzle_number, ruleset_version,
      unnest(array[null::text, attempt_id]) excluded
    from public.daily_at_bat_results
  ), old as (
    select k.*, i::smallint pitch_number, b.points, b.result_count
    from keys k cross join generate_series(1,9) i
    cross join lateral public.daily_nine_at_bat_score_buckets_v2(
      k.puzzle_id, k.puzzle_date, k.puzzle_number, k.ruleset_version, i::smallint, k.excluded
    ) b
  ), batched as (
    select k.*, b.*
    from keys k cross join lateral public.daily_nine_scorecard_buckets_v1(
      k.puzzle_id, k.puzzle_date, k.puzzle_number, k.ruleset_version, k.excluded
    ) b
  ), delta as (
    (table old except all table batched) union all (table batched except all table old)
  )
  select (select count(*) from keys), (select count(*) from old), count(*)
    into cases, buckets, differences from delta;
  if cases = 0 or buckets = 0 then raise exception 'Requires seeded isolated Daily observations'; end if;
  if differences <> 0 then raise exception 'Scorecard bucket mismatch'; end if;
end;
$test$;
rollback;
