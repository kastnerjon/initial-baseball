-- WIP migration candidate; not in migrations until CLI-generated and reviewed.
-- Original Primary only. No backfill, no changes to named editions or cutoffs.
create table public.original_primary_attempt_states (
  attempt_id uuid primary key default gen_random_uuid(),
  puzzle_id text not null,
  puzzle_date date not null,
  puzzle_number integer not null check (puzzle_number > 0),
  browser_key_digest text not null check (browser_key_digest ~ '^[0-9a-f]{64}$'),
  frozen_digest text not null check (frozen_digest ~ '^[0-9a-f]{64}$'),
  started_at timestamptz not null,
  current_progression_token text,
  revision bigint not null default 0 check (revision between 0 and 27),
  terminal_at_bats jsonb not null default '[]'::jsonb,
  status text not null default 'active',
  account_bound boolean not null default false,
  account_id uuid references auth.users(id) on delete set null,
  verified_revision bigint,
  unique (puzzle_id, browser_key_digest),
  check (isfinite(puzzle_date) and puzzle_id ~ '^daily-[0-9]{4}-[0-9]{2}-[0-9]{2}-editorial-[0-9a-f]{8}$'),
  check ((started_at at time zone 'America/Los_Angeles')::date = puzzle_date),
  check (current_progression_token is null or
    (current_progression_token like 'original-primary-attempt-proof-v1.%' and octet_length(current_progression_token) <= 16384)),
  check (jsonb_typeof(terminal_at_bats) = 'array' and jsonb_array_length(terminal_at_bats) <= 9),
  check ((status = 'active' and jsonb_array_length(terminal_at_bats) < 9)
    or (status = 'completed' and jsonb_array_length(terminal_at_bats) = 9)),
  check (current_progression_token is not null or (revision = 0 and not account_bound and terminal_at_bats = '[]'::jsonb)),
  check ((account_id is null and verified_revision is null) or
    (account_bound and account_id is not null and verified_revision is not null and verified_revision = revision and revision > 0))
);
create index original_primary_attempt_account_idx on public.original_primary_attempt_states(account_id)
  where account_id is not null;
alter table public.original_primary_attempt_states enable row level security;
revoke all on public.original_primary_attempt_states from public, anon, authenticated, service_role;
grant select, insert, update on public.original_primary_attempt_states to service_role;

create table public.daily_result_account_links (
  submission_id text primary key references public.daily_completed_results(submission_id) on delete cascade,
  account_id uuid not null references auth.users(id) on delete cascade,
  linked_at timestamptz not null default now(),
  check (submission_id ~ '^original-primary-[0-9a-f-]{36}$')
);
create index daily_result_account_links_history_idx on public.daily_result_account_links(account_id,linked_at desc,submission_id);
alter table public.daily_result_account_links enable row level security;
revoke all on public.daily_result_account_links from public, anon, authenticated, service_role;
grant select, insert on public.daily_result_account_links to service_role;

-- Auth deletion creates a permanent tombstone. A later login cannot claim it.
create function public.guard_original_primary_attempt_owner() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if tg_op = 'UPDATE' then
    if old.account_bound and (not new.account_bound or
      (new.account_id is not null and new.account_id is distinct from old.account_id)) then
      raise exception 'Original Primary account cannot be reassigned.' using errcode='23514';
    end if;
    if not old.account_bound and new.account_bound and
      (old.status <> 'active' or new.revision <> old.revision + 1 or new.account_id is null) then
      raise exception 'Only a winning active transition may bind.' using errcode='23514';
    end if;
    if new.account_id is null then new.verified_revision := null; end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_original_primary_attempt_owner() from public, anon, authenticated, service_role;
grant execute on function public.guard_original_primary_attempt_owner() to service_role;
create trigger original_primary_attempt_owner_guard before update on public.original_primary_attempt_states
for each row execute function public.guard_original_primary_attempt_owner();

-- Read the existing coherent release authority, not a caller-supplied roster.
-- A digest of the immutable clue snapshot also binds later actions to the same materialization.
create function public.original_primary_attempt_frozen_digest(p_date date,p_id text,p_number integer)
returns text language plpgsql security invoker set search_path='' as $$
declare
  v_state jsonb; v_ed jsonb; v_receipt jsonb; v_prepared jsonb; v_clues jsonb;
  v_observed timestamptz; v_cutoff date; v_prepared_from date;
begin
  if p_date is null or p_id is null or p_number is null or p_number <= 0 or
    p_id !~ ('^daily-' || p_date::text || '-editorial-[0-9a-f]{8}$') then
    raise exception 'Original Primary cohort unavailable.' using errcode='22023';
  end if;
  v_state := public.read_authoritative_original_primary(p_date);
  v_ed := v_state->'editorial';
  v_receipt := v_state->'receipt';
  v_prepared := v_ed->'prepared_snapshot';
  v_observed := (v_state->>'observed_at')::timestamptz;
  v_cutoff := (v_state->>'required_from')::date;
  v_prepared_from := (v_state->>'prepared_from')::date;
  if v_observed is null or p_date > (v_observed at time zone 'America/Los_Angeles')::date
    or jsonb_typeof(v_ed) is distinct from 'object'
    or v_ed->>'id' is distinct from ('daily-' || p_date::text || '-v1')
    or v_ed->>'version' is distinct from '1'
    or v_ed->>'puzzle_date' is distinct from p_date::text
    or v_ed->>'puzzle_number' is distinct from p_number::text
    or coalesce(v_ed->>'status','') not in ('scheduled','published') then
    raise exception 'Original Primary cohort unavailable.' using errcode='22023';
  end if;
  if v_prepared_from is not null and p_date >= v_prepared_from then
    if v_prepared_from is distinct from v_cutoff or v_ed->>'status' is distinct from 'scheduled'
      or v_ed->>'sealed_snapshot_date' is not null or v_receipt is distinct from 'null'::jsonb
      or jsonb_typeof(v_prepared) is distinct from 'object'
      or v_prepared->>'schemaVersion' is distinct from '1'
      or v_prepared->>'editorialRevision' is distinct from v_ed->>'revision'
      or v_prepared->>'puzzleId' is distinct from p_id
      or v_prepared->>'puzzleDate' is distinct from p_date::text
      or v_prepared->>'puzzleNumber' is distinct from p_number::text
      or v_prepared->>'rulesetVersion' is distinct from 'points-v4'
      or (v_prepared->>'preparedAt') is null
      or (v_prepared->>'preparedAt')::timestamptz > v_observed
      or ((v_prepared->>'preparedAt')::timestamptz at time zone 'America/Los_Angeles')::date >= p_date then
      raise exception 'Prepared Primary cohort unavailable.' using errcode='22023';
    end if;
    v_clues := v_prepared->'clueSnapshot';
  else
    if v_ed->>'sealed_snapshot_date' is distinct from p_date::text
      or jsonb_typeof(v_receipt) is distinct from 'object'
      or v_receipt->>'puzzle_id' is distinct from p_id
      or v_receipt->>'puzzle_date' is distinct from p_date::text
      or v_receipt->>'puzzle_number' is distinct from p_number::text
      or v_receipt->>'ruleset_version' is distinct from 'points-v4'
      or v_receipt->>'issued_at' is null or (v_receipt->>'issued_at')::timestamptz > v_observed
      or v_receipt->>'editorial_revision' is null or v_ed->>'revision' is null
      or (v_ed->>'revision')::integer < (v_receipt->>'editorial_revision')::integer +
        (case when v_ed->>'status' = 'scheduled' then 1 else 2 end) then
      raise exception 'Marked Primary cohort unavailable.' using errcode='22023';
    end if;
    v_clues := v_receipt->'clue_snapshot';
  end if;
  if jsonb_typeof(v_clues) is distinct from 'object' or v_clues->>'schemaVersion' is distinct from '1'
    or jsonb_typeof(v_clues->'pitches') is distinct from 'array'
    or jsonb_array_length(v_clues->'pitches') <> 9
    or jsonb_typeof(v_clues->'hintLayout') is distinct from 'array'
    or jsonb_array_length(v_clues->'hintLayout') <> 4 then
    raise exception 'Original Primary frozen clues unavailable.' using errcode='22023';
  end if;
  return encode(sha256(convert_to(v_clues::text,'UTF8')),'hex');
end $$;

-- One service-only operation for all attempt state reads and writes.
-- Inputs originate from a server-verified Auth session and signed browser credential.
-- No public RPC is granted. The server verifies HMAC and engine results before advance.
create function public.original_primary_attempt_operation(
  p_action text,p_puzzle_id text,p_date date,p_number integer,p_browser_digest text,p_account_id uuid,
  p_attempt_id uuid default null,p_expected_revision bigint default null,p_expected_token text default null,
  p_next_token text default null,p_facts jsonb default null,p_rows jsonb default null,p_completion jsonb default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_frozen text; v_now timestamptz; v_state public.original_primary_attempt_states%rowtype;
  v_len integer; v_old_len integer; v_i integer; v_fact jsonb; v_row jsonb; v_existing jsonb;
  v_result_id text; v_points numeric; v_strikeouts integer; v_summary jsonb; v_account uuid;
begin
  if coalesce(p_action,'') not in ('reserve','read','initialize','advance')
    or p_browser_digest is null or p_browser_digest !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid Original Primary operation.' using errcode='22023';
  end if;
  v_frozen := public.original_primary_attempt_frozen_digest(p_date,p_puzzle_id,p_number);
  if p_action = 'reserve' then
    v_now := clock_timestamp();
    if p_date <> (v_now at time zone 'America/Los_Angeles')::date then
      raise exception 'Original Primary new start unavailable.' using errcode='22023';
    end if;
    insert into public.original_primary_attempt_states(puzzle_id,puzzle_date,puzzle_number,browser_key_digest,frozen_digest,started_at)
      values(p_puzzle_id,p_date,p_number,p_browser_digest,v_frozen,v_now)
      on conflict(puzzle_id,browser_key_digest) do nothing;
  end if;
  -- The row lock covers authorization, CAS, every result write and final account link.
  select * into v_state from public.original_primary_attempt_states
    where puzzle_id=p_puzzle_id and browser_key_digest=p_browser_digest for update;
  if not found then
    if p_action='read' then return null; end if;
    raise exception 'Original Primary attempt unavailable.' using errcode='22023';
  end if;
  if v_state.puzzle_date is distinct from p_date or v_state.puzzle_number is distinct from p_number
    or v_state.frozen_digest is distinct from v_frozen
    or (v_state.account_id is not null and v_state.account_id is distinct from p_account_id) then
    raise exception 'Original Primary attempt unavailable.' using errcode='22023';
  end if;
  if p_action in ('reserve','read') then return to_jsonb(v_state); end if;
  if v_state.attempt_id is distinct from p_attempt_id or p_next_token is null
    or p_next_token not like 'original-primary-attempt-proof-v1.%' or octet_length(p_next_token)>16384 then
    raise exception 'Original Primary transition unavailable.' using errcode='22023';
  end if;
  if p_action='initialize' then
    if v_state.current_progression_token is null then
      update public.original_primary_attempt_states set current_progression_token=p_next_token
        where attempt_id=p_attempt_id returning * into v_state;
    end if;
    return to_jsonb(v_state);
  end if;
  if p_expected_token is null or p_expected_token=p_next_token or p_expected_revision is null
    or p_expected_revision<0 or p_expected_revision>=27
    or jsonb_typeof(p_facts) is distinct from 'array' or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'Invalid Original Primary advance.' using errcode='22023';
  end if;
  v_len := jsonb_array_length(p_facts);
  v_old_len := jsonb_array_length(v_state.terminal_at_bats);
  if v_len>9 or jsonb_array_length(p_rows)<>v_len
    or (v_len=9) is distinct from (p_completion is not null) then
    raise exception 'Invalid Original Primary result envelope.' using errcode='22023';
  end if;
  -- Identical concurrent retry: return the winner, NEVER update provenance.
  if v_state.current_progression_token=p_next_token and v_state.revision=p_expected_revision+1
    and v_state.terminal_at_bats=p_facts then return to_jsonb(v_state); end if;
  if v_state.status <> 'active' or v_state.current_progression_token is distinct from p_expected_token
    or v_state.revision is distinct from p_expected_revision or v_len not between v_old_len and v_old_len+1 then
    raise exception 'Conflicting Original Primary progression.' using errcode='22023';
  end if;
  for v_i in 0..v_old_len-1 loop
    if p_facts->v_i is distinct from v_state.terminal_at_bats->v_i then
      raise exception 'Original Primary prefix changed.' using errcode='22023';
    end if;
  end loop;

  v_account := case when v_state.account_bound then v_state.account_id else p_account_id end;
  update public.original_primary_attempt_states set
    current_progression_token=p_next_token, revision=revision+1,terminal_at_bats=p_facts,
    status=case when v_len=9 then 'completed' else 'active' end,
    account_bound=account_bound or v_account is not null, account_id=v_account,
    verified_revision=case when v_account is not null then revision+1 else null end
    where attempt_id=p_attempt_id returning * into v_state;

  v_result_id := 'original-primary-' || p_attempt_id::text;
  for v_i in 1..v_len loop
    v_fact := p_facts->(v_i-1); v_row := p_rows->(v_i-1);
    if jsonb_typeof(v_fact) is distinct from 'object' or jsonb_typeof(v_row) is distinct from 'object'
      or v_fact->>'pitchNumber' is distinct from v_i::text
      or v_row->>'attempt_id' is distinct from v_result_id or v_row->>'schema_version' is distinct from '1'
      or v_row->>'puzzle_id' is distinct from p_puzzle_id or v_row->>'puzzle_date' is distinct from p_date::text
      or v_row->>'puzzle_number' is distinct from p_number::text or v_row->>'ruleset_version' is distinct from 'points-v4'
      or v_row->>'pitch_number' is distinct from v_i::text
      or v_row->'initials' is distinct from v_fact->'initials'
      or v_row->'outcome' is distinct from v_fact->'outcome'
      or v_row->'hints_revealed' is distinct from v_fact->'hintsRevealed'
      or v_row->'wrong_guesses' is distinct from v_fact->'wrongGuesses'
      or v_row->'resolution' is distinct from v_fact->'resolution' then
      raise exception 'Original Primary terminal fact mismatch.' using errcode='22023';
    end if;
    insert into public.daily_at_bat_results(attempt_id,schema_version,puzzle_id,puzzle_date,puzzle_number,ruleset_version,
      pitch_number,initials,outcome,hints_revealed,wrong_guesses,resolution,awarded_points)
      values(v_result_id,1,p_puzzle_id,p_date,p_number,'points-v4',v_i,
        v_row->>'initials',v_row->>'outcome',(v_row->>'hints_revealed')::smallint,
        (v_row->>'wrong_guesses')::smallint,v_row->>'resolution',(v_row->>'awarded_points')::numeric)
      on conflict on constraint daily_at_bat_results_pkey do nothing;
    select to_jsonb(r)-'created_at' into v_existing from public.daily_at_bat_results r
      where r.attempt_id=v_result_id and r.puzzle_id=p_puzzle_id and r.ruleset_version='points-v4' and r.pitch_number=v_i;
    if v_existing is distinct from v_row then raise exception 'Original Primary result conflict.' using errcode='23505'; end if;
  end loop;
  if (select count(*) from public.daily_at_bat_results where attempt_id=v_result_id)<>v_len then
    raise exception 'Original Primary result prefix conflict.' using errcode='23505';
  end if;

  if v_len=9 then
    select sum(awarded_points),count(*) filter(where outcome='K') into v_points,v_strikeouts
      from public.daily_at_bat_results where attempt_id=v_result_id and puzzle_id=p_puzzle_id and ruleset_version='points-v4';
    v_summary := jsonb_build_object('points',v_points,'maximumPoints',36,'atBatsCompleted',9,
      'totalAtBats',9,'completed',true,'strikeouts',v_strikeouts);
    if p_completion is distinct from jsonb_build_object('submission_id',v_result_id,'schema_version',1,
      'puzzle_id',p_puzzle_id,'puzzle_date',p_date::text,'puzzle_number',p_number,'ruleset_version','points-v4',
      'completed_at_bats',p_facts,'summary',v_summary) then
      raise exception 'Original Primary completed result mismatch.' using errcode='22023';
    end if;
    -- A pre-existing completion is a conflict, not a permission to claim it.
    insert into public.daily_completed_results(submission_id,schema_version,puzzle_id,puzzle_date,puzzle_number,
      ruleset_version,completed_at_bats,summary) values(v_result_id,1,p_puzzle_id,p_date,p_number,'points-v4',p_facts,v_summary);
    if v_account is not null then
      insert into public.daily_result_account_links(submission_id,account_id) values(v_result_id,v_account);
    end if;
  end if;
  return to_jsonb(v_state);
end $$;
revoke all on function public.original_primary_attempt_frozen_digest(date,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.original_primary_attempt_frozen_digest(date,text,integer) to service_role;
revoke all on function public.original_primary_attempt_operation(text,text,date,integer,text,uuid,uuid,bigint,text,text,jsonb,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.original_primary_attempt_operation(text,text,date,integer,text,uuid,uuid,bigint,text,text,jsonb,jsonb,jsonb)
  to service_role;

-- Defense against old service-backed ingestion routes during rollout/rollback.
-- The canonical transition updates the private attempt in the same transaction
-- before its inserts. No external writer can see an uncommitted new prefix.
create function public.guard_original_primary_result_namespace() returns trigger
language plpgsql security invoker set search_path='' as $$
declare v_id text; v_state public.original_primary_attempt_states%rowtype; v_fact jsonb;
begin
  if tg_table_name='daily_completed_results' then v_id:=new.submission_id; else v_id:=new.attempt_id; end if;
  if v_id not like 'original-primary-%' then return new; end if;
  if v_id !~ '^original-primary-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'Reserved Original Primary result identity.' using errcode='23514';
  end if;
  select * into v_state from public.original_primary_attempt_states
    where attempt_id=substring(v_id from 18)::uuid;
  if not found or new.puzzle_id is distinct from v_state.puzzle_id
    or new.puzzle_date is distinct from v_state.puzzle_date or new.puzzle_number is distinct from v_state.puzzle_number
    or new.ruleset_version is distinct from 'points-v4' or new.schema_version is distinct from 1 then
    raise exception 'Reserved Original Primary result identity.' using errcode='23514';
  end if;
  if tg_table_name='daily_completed_results' then
    if v_state.status<>'completed' or new.completed_at_bats is distinct from v_state.terminal_at_bats then
      raise exception 'Reserved Original Primary completion.' using errcode='23514';
    end if;
  else
    v_fact:=v_state.terminal_at_bats->(new.pitch_number-1);
    if v_fact is null or v_fact->>'pitchNumber' is distinct from new.pitch_number::text
      or v_fact->>'initials' is distinct from new.initials
      or v_fact->>'outcome' is distinct from new.outcome
      or v_fact->>'hintsRevealed' is distinct from new.hints_revealed::text
      or v_fact->>'wrongGuesses' is distinct from new.wrong_guesses::text
      or v_fact->>'resolution' is distinct from new.resolution then
      raise exception 'Reserved Original Primary at-bat.' using errcode='23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_original_primary_result_namespace() from public,anon,authenticated,service_role;
grant execute on function public.guard_original_primary_result_namespace() to service_role;
create trigger original_primary_completed_namespace_guard before insert on public.daily_completed_results
  for each row execute function public.guard_original_primary_result_namespace();
create trigger original_primary_at_bat_namespace_guard before insert on public.daily_at_bat_results
  for each row execute function public.guard_original_primary_result_namespace();

-- Preserve existing cutover and named-edition eligibility; include exact server-owned Primary results.
-- Additive/default-off projection. Existing v1 callers and named rows are unchanged.
-- Activate only after isolated QA and explicit production authorization.
create or replace function public.daily_nine_leaderboard_v2(
  p_puzzle_id text, p_puzzle_date date, p_puzzle_number integer,
  p_ruleset_version text, p_own_submission_id text, p_cutover_date date
)
returns table (
  display_name text, points numeric, rank_number bigint,
  is_own_entry boolean, total_entries bigint, has_stored_name boolean
)
language sql stable security invoker set search_path = ''
as $fn$
  with eligible as (
    select r.submission_id, coalesce(n.display_name, 'Anonymous') as display_name,
      n.submission_id is not null as has_stored_name, r.created_at,
      (r.summary->>'points')::numeric as points
    from public.daily_completed_results r
    left join public.daily_nine_leaderboard_entries n using (submission_id)
    where r.puzzle_id=p_puzzle_id and r.puzzle_date=p_puzzle_date
      and r.puzzle_number=p_puzzle_number and r.ruleset_version=p_ruleset_version
      and p_ruleset_version='points-v4'
      and p_cutover_date is not null and isfinite(p_cutover_date)
      and p_puzzle_date >= p_cutover_date
      and p_puzzle_date <= (now() at time zone 'America/Los_Angeles')::date
      and (
        (n.submission_id is not null and r.submission_id not like 'original-primary-%')
        or (
          r.created_at >= (r.puzzle_date::timestamp at time zone 'America/Los_Angeles')
          and jsonb_array_length(r.completed_at_bats)=9
          and (
            -- Primary: current exact editorial identity and the existing active
            -- browser contribution journal's nine immutable matching observations.
            -- This is consistency validation, NOT cryptographic first-play proof.
            (r.puzzle_id ~ ('^daily-'||r.puzzle_date::text||'-editorial-[a-f0-9]{8}$')
              and r.submission_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
              and (select count(*) from jsonb_array_elements(r.completed_at_bats) with ordinality b(fact,slot)
                join public.daily_at_bat_results a
                  on a.attempt_id=r.submission_id and a.puzzle_id=r.puzzle_id
                  and a.puzzle_date=r.puzzle_date and a.puzzle_number=r.puzzle_number
                  and a.ruleset_version=r.ruleset_version and a.pitch_number=b.slot
                  and b.fact->>'pitchNumber'=b.slot::text
                  and a.initials=b.fact->>'initials' and a.outcome=b.fact->>'outcome'
                  and a.hints_revealed::text=b.fact->>'hintsRevealed'
                  and a.wrong_guesses::text=b.fact->>'wrongGuesses'
                  and a.resolution=b.fact->>'resolution'
                  and a.created_at >= (r.puzzle_date::timestamp at time zone 'America/Los_Angeles')
              )=9
              and (select sum(a.awarded_points) from public.daily_at_bat_results a
                where a.attempt_id=r.submission_id and a.puzzle_id=r.puzzle_id
                  and a.puzzle_date=r.puzzle_date and a.puzzle_number=r.puzzle_number
                  and a.ruleset_version=r.ruleset_version)=(r.summary->>'points')::numeric
            )
            or exists (
              -- Original Primary: the separately signed, server-owned ledger
              -- must agree with all nine immutable observations and the final score.
              -- Guest and account-owned attempts use the same eligibility rule.
              select 1 from public.original_primary_attempt_states a
              where r.submission_id='original-primary-'||a.attempt_id::text
                and a.puzzle_id=r.puzzle_id and a.puzzle_date=r.puzzle_date
                and a.puzzle_number=r.puzzle_number and a.status='completed'
                and a.current_progression_token like 'original-primary-attempt-proof-v1.%'
                and a.terminal_at_bats=r.completed_at_bats
                and (a.started_at at time zone 'America/Los_Angeles')::date=r.puzzle_date
                and (select count(*) from jsonb_array_elements(r.completed_at_bats) with ordinality b(fact,slot)
                  join public.daily_at_bat_results ab
                    on ab.attempt_id=r.submission_id and ab.puzzle_id=r.puzzle_id
                    and ab.puzzle_date=r.puzzle_date and ab.puzzle_number=r.puzzle_number
                    and ab.ruleset_version=r.ruleset_version and ab.pitch_number=b.slot
                    and b.fact->>'pitchNumber'=b.slot::text
                    and ab.initials=b.fact->>'initials' and ab.outcome=b.fact->>'outcome'
                    and ab.hints_revealed::text=b.fact->>'hintsRevealed'
                    and ab.wrong_guesses::text=b.fact->>'wrongGuesses'
                    and ab.resolution=b.fact->>'resolution'
                    and ab.created_at >= (r.puzzle_date::timestamp at time zone 'America/Los_Angeles')
                )=9
                and (select sum(ab.awarded_points) from public.daily_at_bat_results ab
                  where ab.attempt_id=r.submission_id and ab.puzzle_id=r.puzzle_id
                    and ab.puzzle_date=r.puzzle_date and ab.puzzle_number=r.puzzle_number
                    and ab.ruleset_version=r.ruleset_version)=(r.summary->>'points')::numeric
            )
            or exists (
              select 1 from public.official_daily_attempt_states a
              join public.official_daily_publications p on p.puzzle_id=a.puzzle_id
              where a.puzzle_id=r.puzzle_id
                and r.submission_id='official-'||a.puzzle_id||'-'||a.attempt_id::text
                and a.status='completed' and a.completed_at >= a.started_at
                and a.terminal_at_bats=r.completed_at_bats
                and p.puzzle_date=r.puzzle_date and p.puzzle_number=r.puzzle_number
                and p.ruleset_version=r.ruleset_version and p.competition_mode='ranked'
                and a.started_at >= (r.puzzle_date::timestamp at time zone 'America/Los_Angeles')
                -- Ranked issued editions remain competitive on later archive dates.
                -- The immutable publication mode, not the date of first start, excludes practice.
            )
          )
        )
      )
  ), ranked as (
    select e.*, rank() over(order by e.points desc) as rank_number,
      row_number() over(order by e.points desc,e.created_at,e.submission_id) as display_order,
      count(*) over() as total_entries
    from eligible e
  )
  select r.display_name,r.points,r.rank_number,
    p_own_submission_id is not null and r.submission_id=p_own_submission_id,
    r.total_entries,r.has_stored_name
  from ranked r
  where r.display_order<=10 or r.submission_id=p_own_submission_id
  order by r.display_order;
$fn$;
revoke all on function public.daily_nine_leaderboard_v2(text,date,integer,text,text,date)
  from public,anon,authenticated,service_role;
grant execute on function public.daily_nine_leaderboard_v2(text,date,integer,text,text,date)
  to service_role;
comment on function public.daily_nine_leaderboard_v2(text,date,integer,text,text,date) is
  'Service-only forward-cutover leaderboard; existing names plus eligible unnamed exact-cohort results, no result IDs or private facts returned.';
