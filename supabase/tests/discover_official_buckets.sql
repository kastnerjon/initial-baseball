begin;
set local role service_role;
-- Run on an isolated database with the migration installed. No result writes.
do $test$
declare
  fn regprocedure := 'public.discover_official_buckets_v1(jsonb)'::regprocedure;
  keys jsonb;
  sample jsonb;
  bad jsonb;
begin
  if has_function_privilege('anon',fn,'execute') or has_function_privilege('authenticated',fn,'execute')
    or not has_function_privilege('service_role',fn,'execute')
    or not exists (select 1 from pg_proc where oid=fn and not prosecdef and provolatile='s')
  then raise exception 'Unexpected Discover privileges'; end if;
  if public.discover_official_buckets_v1('[]') is distinct from '[]'::jsonb
  then raise exception 'Empty list'; end if;
  select jsonb_agg(jsonb_build_object('id','fixture-'||n,'day','2026-12-16','number',n) order by n)
    into keys from generate_series(1,31) n;
  sample := public.discover_official_buckets_v1(keys);
  if jsonb_array_length(sample) is distinct from 31 or exists (
    select 1 from jsonb_array_elements(sample) with ordinality as k(item,pos)
    where item is distinct from ((keys->(pos::integer-1)) || jsonb_build_object('buckets',(
      select coalesce(jsonb_agg(to_jsonb(b) order by b.points),'[]'::jsonb)
      from public.daily_nine_completed_score_buckets_v2(
        'fixture-'||pos, '2026-12-16', pos::integer, 'points-v4', null
      ) b
    )))
  ) then raise exception 'Changed identity, order or v2 aggregate'; end if;
  foreach bad in array array[null::jsonb, 'null'::jsonb, '{}'::jsonb, '[{}]'::jsonb,
      keys || (keys->0), jsonb_set(keys,'{0,number}','0'), jsonb_set(keys,'{0,id}','null'),
      jsonb_set(keys,'{0,day}','"tomorrow"'), jsonb_set(keys,'{0,id}',to_jsonb(repeat('x',8193)))]
  loop
    begin
      perform public.discover_official_buckets_v1(bad);
      raise exception 'Invalid request accepted';
    exception when sqlstate '22023' then null;
    end;
  end loop;
end;
$test$;

-- A populated isolated environment must also exercise a nonempty cohort.
-- Compare aggregate-only output without returning scores or result identifiers.
do $test$
declare
  fixture record;
  expected jsonb;
  received jsonb;
begin
  select puzzle_id,puzzle_date,puzzle_number into strict fixture
    from public.daily_completed_results where ruleset_version='points-v4' limit 1;
  select jsonb_agg(to_jsonb(b) order by b.points) into expected
    from public.daily_nine_completed_score_buckets_v2(
      fixture.puzzle_id,fixture.puzzle_date,fixture.puzzle_number,'points-v4',null
    ) b;
  received := public.discover_official_buckets_v1(jsonb_build_array(jsonb_build_object(
    'id',fixture.puzzle_id,'day',fixture.puzzle_date,'number',fixture.puzzle_number
  )))->0->'buckets';
  if expected is null or received is distinct from expected then
    raise exception 'Populated v2 comparison mismatch';
  end if;
end;
$test$;
rollback;
