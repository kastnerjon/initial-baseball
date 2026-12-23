-- DRAFT ONLY. No migration or activation. Completion-only, no attempt ledger.
-- Existing results remain immutable. Protected cohort starts on an explicitly
-- authorized future Pacific date; NULL means OFF. Never move/reset after activation.
create table public.primary_daily_signed_policy (
  singleton boolean primary key default true check (singleton),
  cutover_date date check (cutover_date is null or isfinite(cutover_date))
);
insert into public.primary_daily_signed_policy(singleton) values(true);
alter table public.primary_daily_signed_policy enable row level security;
revoke all on public.primary_daily_signed_policy from public,anon,authenticated,service_role;
grant select on public.primary_daily_signed_policy to service_role;

-- Private terminal receipt: authoritative facts and ownership for every signed
-- completion, including private-only duplicates/practice. No raw token stored.
create table public.primary_daily_signed_completions (
  submission_id text primary key check (submission_id ~ '^primary-signed-[0-9a-f-]{36}$'),
  puzzle_id text not null,
  puzzle_date date not null,
  ruleset_version text not null check (ruleset_version='points-v4'),
  started_at timestamptz not null,
  browser_digest text not null check (browser_digest ~ '^[0-9a-f]{64}$'),
  account_bound boolean not null,
  account_id uuid references auth.users(id) on delete set null,
  purpose text not null check (purpose in ('ranked','practice')),
  eligible boolean not null,
  result_row jsonb not null,
  at_bat_rows jsonb not null check (jsonb_typeof(at_bat_rows)='array' and jsonb_array_length(at_bat_rows)=9),
  created_at timestamptz not null default now(),
  check (account_bound or account_id is null),
  check (not eligible or purpose='ranked'),
  check (puzzle_id ~ ('^daily-'||puzzle_date::text||'-editorial-[a-f0-9]{8}$'))
);
-- Unique indexes are the competition winners, not first-ever-start claims.
create unique index primary_daily_signed_account_winner on public.primary_daily_signed_completions(puzzle_id,ruleset_version,account_id)
  where eligible and account_id is not null;
create unique index primary_daily_signed_guest_winner on public.primary_daily_signed_completions(puzzle_id,ruleset_version,browser_digest)
  where eligible and not account_bound;
create index primary_daily_signed_history on public.primary_daily_signed_completions(account_id,created_at desc,submission_id)
  where account_id is not null;
alter table public.primary_daily_signed_completions enable row level security;
revoke all on public.primary_daily_signed_completions from public,anon,authenticated,service_role;
grant select on public.primary_daily_signed_completions to service_role;

-- Fence BOTH result writers in the protected date cohort, irrespective of
-- caller-generated ID; reserve the signed namespace even while policy is OFF.
-- Only the matching eligible receipt can authorize the exact immutable rows.
create function public.guard_primary_daily_signed_result() returns trigger
language plpgsql security invoker set search_path='' as $guard$
declare
  v_id text; v_row jsonb:=to_jsonb(new)-'created_at'; v_cutover date;
begin
  v_id:=case when tg_table_name='daily_completed_results' then v_row->>'submission_id'
    else v_row->>'attempt_id' end;
  select cutover_date into v_cutover from public.primary_daily_signed_policy where singleton;
  if not found then raise exception 'Missing Primary signed policy' using errcode='23514'; end if;
  if v_id like 'primary-signed-%' or (
    v_cutover is not null and new.puzzle_date>=v_cutover and new.ruleset_version='points-v4'
    and new.puzzle_id ~ ('^daily-'||new.puzzle_date::text||'-editorial-[a-f0-9]{8}$')
  ) then
    if not exists(select 1 from public.primary_daily_signed_completions c
      where c.submission_id=v_id and c.eligible and c.puzzle_id=new.puzzle_id
        and c.puzzle_date=new.puzzle_date and c.ruleset_version=new.ruleset_version
        and (case when tg_table_name='daily_completed_results' then c.result_row=v_row
          else c.at_bat_rows @> jsonb_build_array(v_row) end))
    then raise exception 'Primary signed result authority required' using errcode='23514'; end if;
  end if;
  return new;
end
$guard$;
revoke all on function public.guard_primary_daily_signed_result() from public,anon,authenticated,service_role;
grant execute on function public.guard_primary_daily_signed_result() to service_role;
create trigger primary_daily_signed_completion_guard before insert on public.daily_completed_results
for each row execute function public.guard_primary_daily_signed_result();
create trigger primary_daily_signed_at_bat_guard before insert on public.daily_at_bat_results
for each row execute function public.guard_primary_daily_signed_result();

-- Sole writer of private receipts. Trusted server verifies signature, frozen
-- exact publication, browser, owner and engine facts BEFORE invoking this RPC.
-- Definer is deliberate: service_role cannot insert/update receipts directly.
create function public.commit_primary_daily_signed_completion(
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
  -- Proposed 30-day NEW receipt window, exact retries above remain idempotent.
  if v_cutover is null or v_result.puzzle_date<v_cutover or p_started_at<clock_timestamp()-interval '30 days'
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
