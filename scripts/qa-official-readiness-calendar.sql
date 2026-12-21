-- Read-only calendar probe. No roster IDs, clues, credentials or raw snapshots in output.
with clock as (
  select statement_timestamp() as observed_at,
    (statement_timestamp() at time zone 'America/Los_Angeles')::date as pacific_date
)
select to_char(c.observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as observed_at,
  c.pacific_date, public.original_primary_release_cutoff() as release_from,
  public.original_primary_prepared_cutoff() as prepared_from,
  coalesce((select jsonb_agg(jsonb_build_object(
    'date', e.puzzle_date, 'status', e.status, 'revision', e.revision,
    'snapshot_revision', e.prepared_snapshot->>'editorialRevision',
    'prepared_at', e.prepared_snapshot->>'preparedAt',
    'metadata_ok', coalesce(length(e.prepared_snapshot->>'puzzleId') > 0
      and e.puzzle_number::text = e.prepared_snapshot->>'puzzleNumber'
      and e.puzzle_date::text = e.prepared_snapshot->>'puzzleDate'
      and e.prepared_snapshot->>'rulesetVersion' = 'points-v4'
      and e.prepared_snapshot->>'schemaVersion' = '1', false),
    'roster_ok', case when jsonb_typeof(e.selections) = 'array'
      and jsonb_typeof(e.prepared_snapshot->'clueSnapshot'->'pitches') = 'array'
      then jsonb_array_length(e.selections) = 9
        and jsonb_array_length(e.prepared_snapshot->'clueSnapshot'->'pitches') = 9
        and (select count(distinct s.value->>'canonicalPlayerId') = 9
          from jsonb_array_elements(e.selections) s)
        and not exists (
          select 1 from jsonb_array_elements(e.selections) with ordinality s(value, n)
          join jsonb_array_elements(e.prepared_snapshot->'clueSnapshot'->'pitches')
            with ordinality p(value, n) using (n)
          where s.value->>'slot' is distinct from s.n::text
            or p.value->>'pitchNumber' is distinct from p.n::text
            or s.value->>'canonicalPlayerId' is distinct from p.value->>'canonicalPlayerId'
            or coalesce(length(s.value->>'canonicalPlayerId'),0) = 0
        ) else false end
  ) order by e.puzzle_date) from public.daily_editorial_puzzles e
  where e.puzzle_date between c.pacific_date and c.pacific_date + 30), '[]'::jsonb) as rows
from clock c;
