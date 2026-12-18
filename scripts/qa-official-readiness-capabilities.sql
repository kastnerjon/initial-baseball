-- Read-only capability probe; use isolated QA only.
select to_char(statement_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as observed_at,
  to_regclass('public.daily_editorial_puzzles') is not null as editorial,
  exists(select 1 from information_schema.columns where table_schema='public'
    and table_name='daily_editorial_puzzles' and column_name='prepared_snapshot'
    and data_type='jsonb') as prepared_column,
  to_regprocedure('public.finish_primary_daily_revision(uuid,jsonb)') is not null as revision_writer,
  to_regprocedure('public.read_authoritative_original_primary(date)') is not null as authoritative_reader,
  to_regprocedure('public.original_primary_release_cutoff()') is not null as release_cutoff,
  to_regprocedure('public.original_primary_prepared_cutoff()') is not null as prepared_cutoff;
