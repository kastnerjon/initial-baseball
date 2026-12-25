-- Canonical signed Primary account checkpoints. Additive schema; no feature activation.
-- Preserve existing guest/legacy receipt authority and accepted terminal recovery.
-- The server must verify Auth, frozen puzzle, signed predecessor/successor,
-- exact transcript and browser binding before invoking the write RPC.
create table public.primary_daily_account_checkpoints (
  attempt_id uuid primary key,
  account_id uuid references auth.users(id) on delete set null,
  puzzle_id text not null,
  puzzle_date date not null check (isfinite(puzzle_date)),
  ruleset_version text not null default 'points-v4' check (ruleset_version='points-v4'),
  purpose text not null check (purpose in ('ranked','practice')),
  started_at timestamptz not null check (isfinite(started_at)),
  revision integer not null check (revision between 1 and 27),
  progression_token text not null check (
    length(progression_token) between 1 and 4096
    and progression_token ~ '^primary-daily-signed-attempt-v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'),
  terminal_at_bats jsonb,
  terminal_browser_digest text,
  updated_at timestamptz not null default now(),
  check (puzzle_id ~ ('^daily-'||puzzle_date::text||'-editorial-[a-f0-9]{8}$')),
  check ((started_at at time zone 'America/Los_Angeles')::date>=puzzle_date),
  check (
    (terminal_at_bats is null and terminal_browser_digest is null)
    or (terminal_at_bats is not null and terminal_browser_digest is not null
      and jsonb_typeof(terminal_at_bats)='array'
      and jsonb_array_length(terminal_at_bats)=9
      and terminal_browser_digest ~ '^[0-9a-f]{64}$'
      and revision>=9)
  )
);
create unique index primary_daily_account_checkpoint_scope
  on public.primary_daily_account_checkpoints(account_id,puzzle_id,ruleset_version,purpose)
  where account_id is not null;
alter table public.primary_daily_account_checkpoints enable row level security;
revoke all on public.primary_daily_account_checkpoints from public,anon,authenticated,service_role;
grant select on public.primary_daily_account_checkpoints to service_role;

-- Use exactly the same scope lock as the terminal receipt guard. No remote
-- operation while holding the lock. First actual resolution creates rev 1;
-- later resolved actions CAS the exact stored token/revision. Hint taps stay
-- local and do not call this RPC. A competing first start is a conflict, not a
-- new attempt. Existing completed receipts prevent new canonical starts.
create function public.advance_primary_daily_account_checkpoint(
  p_account_id uuid,p_puzzle_id text,p_puzzle_date date,p_purpose text,
  p_attempt_id uuid,p_started_at timestamptz,p_expected_revision integer,
  p_expected_token text,p_next_token text,p_terminal_at_bats jsonb,
  p_terminal_browser_digest text
) returns jsonb language plpgsql security definer set search_path='' as $advance$
declare v_row public.primary_daily_account_checkpoints%rowtype; v_cutover date; v_now timestamptz;
begin
  if p_account_id is null or p_attempt_id is null
    or p_attempt_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or p_puzzle_date is null or not isfinite(p_puzzle_date)
    or p_puzzle_id is null or p_puzzle_id !~ ('^daily-'||p_puzzle_date::text||'-editorial-[a-f0-9]{8}$')
    or coalesce(p_purpose,'') not in ('ranked','practice')
    or p_started_at is null or not isfinite(p_started_at)
    or (p_started_at at time zone 'America/Los_Angeles')::date<p_puzzle_date
    or p_started_at>clock_timestamp()+interval '60 seconds'
    or p_puzzle_date>(clock_timestamp() at time zone 'America/Los_Angeles')::date
    or p_expected_revision is null or p_expected_revision not between 0 and 26
    or (p_expected_revision=0 and p_expected_token is not null)
    or (p_expected_revision>0 and (p_expected_token is null or length(p_expected_token)>4096))
    or p_next_token is null or length(p_next_token)>4096
    or p_next_token !~ '^primary-daily-signed-attempt-v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'
    or p_next_token is not distinct from p_expected_token
    or (p_terminal_at_bats is null) is distinct from (p_terminal_browser_digest is null)
    or (p_terminal_at_bats is not null and (
      jsonb_typeof(p_terminal_at_bats) is distinct from 'array'
      or p_terminal_browser_digest !~ '^[0-9a-f]{64}$'
      or p_expected_revision<8))
  then raise exception 'Invalid Primary account checkpoint' using errcode='22023'; end if;
  if p_terminal_at_bats is not null and jsonb_array_length(p_terminal_at_bats)<>9
  then raise exception 'Invalid terminal checkpoint facts' using errcode='22023'; end if;
  select cutover_date into v_cutover from public.primary_daily_signed_policy where singleton;
  if v_cutover is null or p_puzzle_date<v_cutover
  then raise exception 'Signed checkpoint cohort unavailable' using errcode='22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended(
    'primary-account-checkpoint:'||p_account_id::text||':'||p_puzzle_id||':'||p_purpose,0));
  select * into v_row from public.primary_daily_account_checkpoints
    where account_id=p_account_id and puzzle_id=p_puzzle_id
      and ruleset_version='points-v4' and purpose=p_purpose for update;
  v_now:=clock_timestamp();
  if p_expected_revision=0 then
    if found then return jsonb_build_object('status','conflict'); end if;
    if exists(select 1 from public.primary_daily_signed_completions
      where account_id=p_account_id and puzzle_id=p_puzzle_id
        and ruleset_version='points-v4' and purpose=p_purpose)
    then return jsonb_build_object('status','completed'); end if;
    if p_started_at<v_now-interval '720 hours' then return jsonb_build_object('status','expired'); end if;
    insert into public.primary_daily_account_checkpoints(
      attempt_id,account_id,puzzle_id,puzzle_date,purpose,started_at,revision,progression_token,updated_at)
    values(p_attempt_id,p_account_id,p_puzzle_id,p_puzzle_date,p_purpose,p_started_at,1,p_next_token,v_now);
    return jsonb_build_object('status','committed','revision',1);
  end if;
  if not found or v_row.attempt_id is distinct from p_attempt_id
    or v_row.started_at is distinct from p_started_at
    or v_row.revision is distinct from p_expected_revision
    or v_row.progression_token is distinct from p_expected_token
    or v_row.terminal_at_bats is not null
  then return jsonb_build_object('status','conflict'); end if;
  if p_started_at<v_now-interval '720 hours' then return jsonb_build_object('status','expired'); end if;
  update public.primary_daily_account_checkpoints set
    revision=p_expected_revision+1,progression_token=p_next_token,
    terminal_at_bats=p_terminal_at_bats,terminal_browser_digest=p_terminal_browser_digest,
    updated_at=v_now where attempt_id=p_attempt_id;
  return jsonb_build_object('status','committed','revision',p_expected_revision+1);
end
$advance$;
revoke all on function public.advance_primary_daily_account_checkpoint(uuid,text,date,text,uuid,timestamptz,integer,text,text,jsonb,text)
  from public,anon,authenticated,service_role;
grant execute on function public.advance_primary_daily_account_checkpoint(uuid,text,date,text,uuid,timestamptz,integer,text,text,jsonb,text)
  to service_role;

-- Preserve the existing immutable receipt and population transaction. Even an
-- old/default-off application writer cannot bypass a canonical checkpoint.
-- Uncheckpointed legacy/guest receipts continue unchanged where no canonical
-- scope or attempt exists; exact existing receipt retries bypass INSERT.
create function public.guard_primary_daily_account_checkpoint_completion()
returns trigger language plpgsql security invoker set search_path='' as $guard$
declare v_row public.primary_daily_account_checkpoints%rowtype;
begin
  if new.account_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(
      'primary-account-checkpoint:'||new.account_id::text||':'||new.puzzle_id||':'||new.purpose,0));
    select * into v_row from public.primary_daily_account_checkpoints
      where account_id=new.account_id and puzzle_id=new.puzzle_id
        and ruleset_version=new.ruleset_version and purpose=new.purpose for update;
  end if;
  if v_row.attempt_id is null then
    select * into v_row from public.primary_daily_account_checkpoints
      where attempt_id=substring(new.submission_id from 16)::uuid for update;
  end if;
  if v_row.attempt_id is null then return new; end if;
  if v_row.account_id is null or new.account_id is distinct from v_row.account_id
    or not new.account_bound
    or new.submission_id is distinct from 'primary-signed-'||v_row.attempt_id::text
    or new.puzzle_id is distinct from v_row.puzzle_id
    or new.puzzle_date is distinct from v_row.puzzle_date
    or new.ruleset_version is distinct from v_row.ruleset_version
    or new.purpose is distinct from v_row.purpose
    or new.started_at is distinct from v_row.started_at
    or v_row.terminal_at_bats is null
    or new.browser_digest is distinct from v_row.terminal_browser_digest
    or (new.result_row->'completed_at_bats') is distinct from v_row.terminal_at_bats
  then raise exception 'Canonical Primary account checkpoint required' using errcode='23514'; end if;
  return new;
end
$guard$;
revoke all on function public.guard_primary_daily_account_checkpoint_completion()
  from public,anon,authenticated,service_role;
grant execute on function public.guard_primary_daily_account_checkpoint_completion() to service_role;
create trigger primary_daily_account_checkpoint_completion_guard
  before insert on public.primary_daily_signed_completions
  for each row execute function public.guard_primary_daily_account_checkpoint_completion();

-- Replace only the receipt admission window predicate; all envelope,
-- idempotency, eligibility and atomic population checks remain unchanged.
create or replace function public.commit_primary_daily_signed_completion(
  p_attempt_id uuid,p_started_at timestamptz,p_browser_digest text,p_account_id uuid,
  p_purpose text,p_result jsonb,p_rows jsonb
) returns jsonb language plpgsql security definer set search_path='' as $commit$
declare
  v_id text:='primary-signed-'||p_attempt_id::text;
  v_result public.daily_completed_results%rowtype;
  v_row public.daily_at_bat_results%rowtype;
  v_saved public.primary_daily_signed_completions%rowtype;
  v_cutover date; v_fact jsonb; v_i integer;
  v_total numeric:=0; v_strikeouts integer:=0;
  v_created boolean:=false; v_eligible boolean:=false;
begin
  if p_attempt_id is null or p_attempt_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or p_started_at is null or not isfinite(p_started_at)
    or p_browser_digest is null or p_browser_digest !~ '^[0-9a-f]{64}$'
    or coalesce(p_purpose,'') not in ('ranked','practice')
    or jsonb_typeof(p_result) is distinct from 'object'
    or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)<>9
  then raise exception 'Invalid signed completion' using errcode='22023'; end if;
  v_result:=jsonb_populate_record(null::public.daily_completed_results,p_result);
  if (to_jsonb(v_result)-'created_at') is distinct from p_result
    or v_result.submission_id is distinct from v_id or v_result.schema_version is distinct from 1
    or v_result.ruleset_version is distinct from 'points-v4'
    or v_result.puzzle_date is null or not isfinite(v_result.puzzle_date)
    or v_result.puzzle_number is null or v_result.puzzle_number<=0
    or v_result.puzzle_id is null or v_result.puzzle_id !~ ('^daily-'||v_result.puzzle_date::text||'-editorial-[a-f0-9]{8}$')
    or jsonb_typeof(v_result.completed_at_bats) is distinct from 'array' or jsonb_array_length(v_result.completed_at_bats)<>9
    or jsonb_typeof(v_result.summary) is distinct from 'object'
    or (p_started_at at time zone 'America/Los_Angeles')::date<v_result.puzzle_date
    or p_started_at>clock_timestamp()+interval '60 seconds'
  then raise exception 'Invalid signed result envelope' using errcode='22023'; end if;
  for v_i in 0..8 loop
    v_fact:=v_result.completed_at_bats->v_i;
    v_row:=jsonb_populate_record(null::public.daily_at_bat_results,p_rows->v_i);
    if (to_jsonb(v_row)-'created_at') is distinct from (p_rows->v_i)
      or v_row.attempt_id is distinct from v_id or v_row.schema_version is distinct from 1
      or v_row.puzzle_id is distinct from v_result.puzzle_id or v_row.puzzle_date is distinct from v_result.puzzle_date
      or v_row.puzzle_number is distinct from v_result.puzzle_number or v_row.ruleset_version is distinct from 'points-v4'
      or v_row.pitch_number is distinct from v_i+1 or v_row.initials is null or btrim(v_row.initials)=''
      or coalesce(v_row.outcome,'') not in ('HR','3B','2B','1B','BB','K')
      or v_row.hints_revealed is null or v_row.hints_revealed not between 0 and 4
      or v_row.wrong_guesses is null or v_row.wrong_guesses not between 0 and 3
      or coalesce(v_row.resolution,'') not in ('correct','strikeout','give_up')
      or v_row.awarded_points is null or v_row.awarded_points not in (0,0.5,1,2,3,4)
      or v_fact is distinct from jsonb_build_object('pitchNumber',v_row.pitch_number,'initials',v_row.initials,
        'outcome',v_row.outcome,'hintsRevealed',v_row.hints_revealed,'wrongGuesses',v_row.wrong_guesses,'resolution',v_row.resolution)
    then raise exception 'Invalid signed at-bat envelope' using errcode='22023'; end if;
    v_total:=v_total+v_row.awarded_points;
    if v_row.outcome='K' then v_strikeouts:=v_strikeouts+1; end if;
  end loop;
  if v_result.summary is distinct from jsonb_build_object('points',v_total,'maximumPoints',36,'atBatsCompleted',9,
    'totalAtBats',9,'completed',true,'strikeouts',v_strikeouts)
  then raise exception 'Invalid signed summary' using errcode='22023'; end if;
  -- Serialize same-attempt concurrent retries, including different valid branches.
  -- Separate unique indexes arbitrate competing attempts for the same player.
  perform pg_advisory_xact_lock(hashtextextended(v_id,0));
  select * into v_saved from public.primary_daily_signed_completions where submission_id=v_id;
  if found then
    if v_saved.account_bound is distinct from (p_account_id is not null)
      or v_saved.account_id is distinct from p_account_id or v_saved.browser_digest is distinct from p_browser_digest
      or v_saved.started_at is distinct from p_started_at or v_saved.purpose is distinct from p_purpose
      or v_saved.result_row is distinct from p_result or v_saved.at_bat_rows is distinct from p_rows
    then raise exception 'Signed completion conflict' using errcode='22023'; end if;
    return jsonb_build_object('status','existing','eligible',v_saved.eligible);
  end if;
  select cutover_date into v_cutover from public.primary_daily_signed_policy where singleton;
  -- Keep the existing new-receipt age limit for every uncheckpointed attempt.
  -- A canonical terminal checkpoint already accepted within the play window
  -- is a durable commitment: allow its exact first receipt after the deadline.
  -- The INSERT guard independently enforces all scope/facts/browser fields.
  if v_cutover is null or v_result.puzzle_date<v_cutover
    or (p_started_at<clock_timestamp()-interval '30 days' and not exists(
      select 1 from public.primary_daily_account_checkpoints c
      where c.attempt_id=p_attempt_id and c.account_id=p_account_id
        and c.puzzle_id=v_result.puzzle_id and c.puzzle_date=v_result.puzzle_date
        and c.ruleset_version='points-v4' and c.purpose=p_purpose
        and c.started_at=p_started_at and c.terminal_browser_digest=p_browser_digest
        and c.terminal_at_bats=v_result.completed_at_bats
        and c.updated_at<=c.started_at+interval '720 hours'))
    or v_result.puzzle_date>(clock_timestamp() at time zone 'America/Los_Angeles')::date
  then raise exception 'Signed cohort unavailable' using errcode='22023'; end if;
  if p_purpose='ranked' then
    insert into public.primary_daily_signed_completions(submission_id,puzzle_id,puzzle_date,ruleset_version,
      started_at,browser_digest,account_bound,account_id,purpose,eligible,result_row,at_bat_rows)
    values(v_id,v_result.puzzle_id,v_result.puzzle_date,'points-v4',p_started_at,p_browser_digest,
      p_account_id is not null,p_account_id,p_purpose,true,p_result,p_rows)
    on conflict do nothing returning true into v_created;
    v_eligible:=coalesce(v_created,false);
  end if;
  if not v_eligible then
    insert into public.primary_daily_signed_completions(submission_id,puzzle_id,puzzle_date,ruleset_version,
      started_at,browser_digest,account_bound,account_id,purpose,eligible,result_row,at_bat_rows)
    values(v_id,v_result.puzzle_id,v_result.puzzle_date,'points-v4',p_started_at,p_browser_digest,
      p_account_id is not null,p_account_id,p_purpose,false,p_result,p_rows);
  else
    -- All ten rows and the private owner receipt commit or roll back together.
    insert into public.daily_at_bat_results(attempt_id,schema_version,puzzle_id,puzzle_date,puzzle_number,ruleset_version,
      pitch_number,initials,outcome,hints_revealed,wrong_guesses,resolution,awarded_points)
    select attempt_id,schema_version,puzzle_id,puzzle_date,puzzle_number,ruleset_version,
      pitch_number,initials,outcome,hints_revealed,wrong_guesses,resolution,awarded_points
    from jsonb_populate_recordset(null::public.daily_at_bat_results,p_rows);
    insert into public.daily_completed_results(submission_id,schema_version,puzzle_id,puzzle_date,puzzle_number,
      ruleset_version,completed_at_bats,summary)
    values(v_id,v_result.schema_version,v_result.puzzle_id,v_result.puzzle_date,v_result.puzzle_number,
      'points-v4',v_result.completed_at_bats,v_result.summary);
  end if;
  return jsonb_build_object('status','created','eligible',v_eligible);
end
$commit$;
revoke all on function public.commit_primary_daily_signed_completion(uuid,timestamptz,text,uuid,text,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.commit_primary_daily_signed_completion(uuid,timestamptz,text,uuid,text,jsonb,jsonb) to service_role;


-- select one canonical account-owned Custom attempt in the
-- existing ledger. No new result store, historical rewrite, or activation.
alter table public.custom_nine_attempt_states
  add column canonical_account_attempt boolean not null default false;
create unique index custom_lineup_canonical_account_attempt
  on public.custom_nine_attempt_states(challenge_id,result_account_id)
  where canonical_account_attempt and result_account_id is not null;

-- Runs AFTER existing provenance guard (alphabetical BEFORE trigger order).
-- Serialize creation, first binding and canonical selection for one scope.
-- Ordinary already-bound CAS transitions do not acquire a scope lock.
-- An old/default-off application must not create a competing bound attempt
-- or tombstone a selected one by advancing without verified provenance.
create function public.guard_custom_lineup_canonical_account_attempt()
returns trigger language plpgsql security invoker set search_path='' as $guard$
declare v_scope_changed boolean;
begin
  if tg_op='UPDATE' then
    if old.canonical_account_attempt and (not new.canonical_account_attempt
      or (old.result_account_id is not null and new.result_account_id is null
        and new.revision is distinct from old.revision))
    then raise exception 'Canonical Custom account provenance required' using errcode='23514'; end if;
    v_scope_changed:=new.result_account_id is distinct from old.result_account_id
      or (new.canonical_account_attempt and not old.canonical_account_attempt);
  else
    v_scope_changed:=true;
  end if;
  if new.canonical_account_attempt and (not new.result_account_bound or new.creator_seen
    or (new.result_account_id is null and (tg_op='INSERT' or not old.canonical_account_attempt)))
  then raise exception 'Invalid canonical Custom attempt' using errcode='23514'; end if;
  if not v_scope_changed or new.result_account_id is null then return new; end if;
  if new.challenge_id not like 'custom-lineup-v2-%' then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'custom-account-attempt:'||new.result_account_id::text||':'||new.challenge_id,0));
  if exists(select 1 from public.custom_nine_attempt_states a
    where a.challenge_id=new.challenge_id and a.result_account_id=new.result_account_id
      and a.attempt_id<>new.attempt_id and (a.canonical_account_attempt or new.canonical_account_attempt))
  then raise exception 'Conflicting canonical Custom account attempt' using errcode='23514'; end if;
  return new;
end
$guard$;
revoke all on function public.guard_custom_lineup_canonical_account_attempt() from public,anon,authenticated,service_role;
grant execute on function public.guard_custom_lineup_canonical_account_attempt() to service_role;
create trigger zz_custom_lineup_canonical_account_guard before insert or update
on public.custom_nine_attempt_states for each row execute function public.guard_custom_lineup_canonical_account_attempt();

-- Trusted server only. Scope derives from verified Auth, never request body.
-- If there is exactly one pre-existing account-owned row, select it in place.
-- If several exist, do not choose by score, recency or browser: preserve all.
-- Bootstrap may create an initial attempt only after obtaining the exact
-- immutable opening token. Subsequent requests use a read of the marker.
create function public.select_custom_lineup_account_attempt(
  p_account_id uuid,p_challenge_id text,p_initial_token text,p_new_digest text
) returns jsonb language plpgsql security invoker set search_path='' as $select$
declare v_row public.custom_nine_attempt_states%rowtype; v_count integer; v_creator uuid;
begin
  if p_account_id is null or p_challenge_id is null
    or p_challenge_id !~ '^custom-lineup-v2-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or p_initial_token is null or octet_length(p_initial_token) not between 1 and 4096
    or p_new_digest is null or p_new_digest !~ '^[0-9a-f]{64}$'
  then raise exception 'Invalid Custom account scope' using errcode='22023'; end if;
  select creator_account_id into v_creator from public.custom_nine_issued_challenges
    where puzzle_id=p_challenge_id and schema_version=2 and ruleset_version='points-v4';
  if not found then return jsonb_build_object('status','not_found'); end if;
  if v_creator is not distinct from p_account_id then return jsonb_build_object('status','creator'); end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'custom-account-attempt:'||p_account_id::text||':'||p_challenge_id,0));
  select count(*) into v_count from (select 1 from public.custom_nine_attempt_states
    where challenge_id=p_challenge_id and result_account_id=p_account_id limit 2) candidates;
  if v_count>1 then return jsonb_build_object('status','ambiguous'); end if;
  if v_count=1 then
    select * into v_row from public.custom_nine_attempt_states
      where challenge_id=p_challenge_id and result_account_id=p_account_id for update;
    if not found or not v_row.result_account_bound or v_row.creator_seen
      or v_row.result_account_verified_revision is distinct from v_row.revision
    then return jsonb_build_object('status','conflict'); end if;
    if not v_row.canonical_account_attempt then
      update public.custom_nine_attempt_states set canonical_account_attempt=true
        where attempt_id=v_row.attempt_id returning * into v_row;
      if not found then return jsonb_build_object('status','conflict'); end if;
    end if;
  else
    insert into public.custom_nine_attempt_states(
      challenge_id,browser_key_digest,attempt_id,revision,current_progression_token,terminal_at_bats,
      status,completed_at,result_account_bound,result_account_id,result_account_verified_revision,canonical_account_attempt)
    values(p_challenge_id,p_new_digest,gen_random_uuid(),0,p_initial_token,'[]','active',null,true,p_account_id,0,true)
    on conflict do nothing returning * into v_row;
    if not found then return jsonb_build_object('status','conflict'); end if;
  end if;
  return jsonb_build_object('status','ready','attempt_id',v_row.attempt_id,'browser_key_digest',v_row.browser_key_digest);
end
$select$;
revoke all on function public.select_custom_lineup_account_attempt(uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.select_custom_lineup_account_attempt(uuid,text,text,text) to service_role;
