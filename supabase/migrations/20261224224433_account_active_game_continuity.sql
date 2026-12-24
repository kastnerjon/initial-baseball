-- canonical signed Primary account checkpoints. No migration,
-- feature activation, or change to the existing guest/legacy receipt authority.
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
declare v_row public.primary_daily_account_checkpoints%rowtype; v_cutover date;
begin
  if p_account_id is null or p_attempt_id is null
    or p_attempt_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or p_puzzle_date is null or not isfinite(p_puzzle_date)
    or p_puzzle_id is null or p_puzzle_id !~ ('^daily-'||p_puzzle_date::text||'-editorial-[a-f0-9]{8}$')
    or coalesce(p_purpose,'') not in ('ranked','practice')
    or p_started_at is null or not isfinite(p_started_at)
    or (p_started_at at time zone 'America/Los_Angeles')::date<p_puzzle_date
    or p_started_at>clock_timestamp()+interval '60 seconds'
    or p_started_at<clock_timestamp()-interval '30 days'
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
  if p_expected_revision=0 then
    if found then return jsonb_build_object('status','conflict'); end if;
    if exists(select 1 from public.primary_daily_signed_completions
      where account_id=p_account_id and puzzle_id=p_puzzle_id
        and ruleset_version='points-v4' and purpose=p_purpose)
    then return jsonb_build_object('status','completed'); end if;
    insert into public.primary_daily_account_checkpoints(
      attempt_id,account_id,puzzle_id,puzzle_date,purpose,started_at,revision,progression_token)
    values(p_attempt_id,p_account_id,p_puzzle_id,p_puzzle_date,p_purpose,p_started_at,1,p_next_token);
    return jsonb_build_object('status','committed','revision',1);
  end if;
  if not found or v_row.attempt_id is distinct from p_attempt_id
    or v_row.started_at is distinct from p_started_at
    or v_row.revision is distinct from p_expected_revision
    or v_row.progression_token is distinct from p_expected_token
    or v_row.terminal_at_bats is not null
  then return jsonb_build_object('status','conflict'); end if;
  update public.primary_daily_account_checkpoints set
    revision=p_expected_revision+1,progression_token=p_next_token,
    terminal_at_bats=p_terminal_at_bats,terminal_browser_digest=p_terminal_browser_digest,
    updated_at=clock_timestamp() where attempt_id=p_attempt_id;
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
