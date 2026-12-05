-- Private forward issuance only. No historical admission or public routing.
create table public.original_primary_snapshots (
  puzzle_date date primary key check (isfinite(puzzle_date)),
  puzzle_number integer unique not null check (puzzle_number > 0),
  puzzle_id text unique not null check (
    puzzle_id ~ '^daily-[0-9]{4}-[0-9]{2}-[0-9]{2}-editorial-[0-9a-f]{8}$'),
  ruleset_version text not null check (ruleset_version = 'points-v4'),
  editorial_revision integer not null check (editorial_revision >= 0),
  clue_snapshot jsonb not null check ((
    clue_snapshot->'schemaVersion' = '1'::jsonb and
    jsonb_array_length(clue_snapshot->'hintLayout') = 4 and
    jsonb_array_length(clue_snapshot->'pitches') = 9
  ) is true),
  issued_at timestamptz not null default clock_timestamp()
);
alter table public.original_primary_snapshots enable row level security;
revoke all on public.original_primary_snapshots from public, anon, authenticated, service_role;
grant select on public.original_primary_snapshots to service_role;
grant insert (puzzle_date,puzzle_number,puzzle_id,ruleset_version,editorial_revision,clue_snapshot)
  on public.original_primary_snapshots to service_role;

-- The trusted server validates the full snapshot and recomputes the original ID.
-- Lock before checking the Pacific date so a blocked writer cannot issue yesterday.
create function public.guard_original_primary_snapshot() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare e public.daily_editorial_puzzles%rowtype;
begin
  select * into e from public.daily_editorial_puzzles where puzzle_date=new.puzzle_date for update;
  if not found or e.status <> 'scheduled' or e.version <> 1 or e.lineup_contract_version <> 1
    or e.id <> 'daily-' || new.puzzle_date::text || '-v1'
    or e.revision <> new.editorial_revision or e.puzzle_number <> new.puzzle_number
    or split_part(new.puzzle_id, '-editorial-', 1) <> 'daily-' || new.puzzle_date::text
    or (select jsonb_agg(jsonb_build_array(s->'slot',s->'canonicalPlayerId') order by (s->>'slot')::int)
        from jsonb_array_elements(e.selections) s) is distinct from
       (select jsonb_agg(jsonb_build_array(p->'pitchNumber',p->'canonicalPlayerId') order by n)
        from jsonb_array_elements(new.clue_snapshot->'pitches') with ordinality a(p,n))
  then raise exception 'Original primary source mismatch' using errcode='22023'; end if;
  new.issued_at := clock_timestamp();
  if new.puzzle_date <= (new.issued_at at time zone 'America/Los_Angeles')::date
  then raise exception 'Forward issuance requires a future date' using errcode='22023'; end if;
  return new;
end $$;
revoke all on function public.guard_original_primary_snapshot() from public, anon, authenticated, service_role;
create trigger check_original_primary before insert on public.original_primary_snapshots
for each row execute function public.guard_original_primary_snapshot();
