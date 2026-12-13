-- Isolated QA only. Trusted server validates individual clue content and ID hash.
begin;
do $$
begin
 if has_table_privilege('anon','public.original_primary_snapshots','select')
 or has_table_privilege('authenticated','public.original_primary_snapshots','select')
 or has_any_column_privilege('service_role','public.original_primary_snapshots','update')
 or has_table_privilege('service_role','public.original_primary_snapshots','delete')
 or has_column_privilege('service_role','public.original_primary_snapshots','issued_at','insert')
 or not (select relrowsecurity from pg_class where oid='public.original_primary_snapshots'::regclass)
 then raise exception 'Unsafe snapshot privileges'; end if;
end $$;
set local role service_role;
do $$
declare
 d date;
 roster jsonb;
 clues jsonb;
 k text;
begin
 select jsonb_agg(jsonb_build_object('slot',n,'canonicalPlayerId','fixture-'||n,'source','manual') order by n),
 jsonb_build_object('schemaVersion',1,'hintLayout','[1,2,3,4]'::jsonb,'pitches',
 jsonb_agg(jsonb_build_object('pitchNumber',n,'canonicalPlayerId','fixture-'||n) order by n))
 into roster,clues from generate_series(1,9) n;
 foreach d in array array[date '2098-01-01',date '2000-01-01'] loop
  k := 'daily-'||d::text||'-editorial-12345678';
  insert into public.daily_editorial_puzzles
    (id,puzzle_date,puzzle_number,status,selections,created_at,created_by,updated_at,updated_by,scheduled_at,scheduled_by)
  values ('daily-'||d::text||'-v1',d,d-date '1900-01-01','scheduled',roster,now(),'qa',now(),'qa',now(),'qa');
  begin
    insert into public.original_primary_snapshots(puzzle_date,puzzle_number,puzzle_id,ruleset_version,editorial_revision,clue_snapshot)
    values(d,d-date '1900-01-01',k,'points-v4',1,clues);
    raise exception 'Accepted stale revision';
  exception when invalid_parameter_value then null; end;
  begin
    insert into public.original_primary_snapshots(puzzle_date,puzzle_number,puzzle_id,ruleset_version,editorial_revision,clue_snapshot)
    values(d,d-date '1900-01-01',k,'points-v4',0,jsonb_set(clues,'{pitches,0,canonicalPlayerId}','"wrong"'));
    raise exception 'Accepted wrong roster';
  exception when invalid_parameter_value then null; end;
  begin
    insert into public.original_primary_snapshots(puzzle_date,puzzle_number,puzzle_id,ruleset_version,editorial_revision,clue_snapshot)
    values(d,d-date '1900-01-01',k,'points-v4',0,clues);
    if d < current_date then raise exception 'Accepted history'; end if;
  exception when invalid_parameter_value then if d > current_date then raise; end if; end;
 end loop;
 if (select count(*) from public.original_primary_snapshots where puzzle_date='2098-01-01' and clue_snapshot=clues) <> 1
 then raise exception 'Missing frozen row'; end if;
end $$;
rollback;
