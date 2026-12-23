-- CLI-generated migration filename; retain exact independently inspectable draft statements below.
-- Primary policy remains OFF. Custom reader/admission behavior changes when this migration is applied.
-- Apply only after protected QA acceptance/rollout review and explicit authorization for production.

-- Exact source: supabase/drafts/primary_daily_signed_completion.sql (555bad417e856d715d3a94e4388ed160f812821d)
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


-- Exact source: supabase/drafts/primary_daily_signed_leaderboard.sql (13246afac0a501192ee8cf09a6174ea5d35f5ef1)
-- DRAFT ONLY; load after primary_daily_signed_completion.sql.
-- Signed Primary cohorts have exclusive authority. Earlier and named cohorts
-- continue to use the unchanged legacy leaderboard functions.
create table public.primary_daily_signed_guest_names (
  submission_id text primary key references public.primary_daily_signed_completions(submission_id) on delete restrict,
  display_name text not null check (display_name=btrim(display_name)
    and char_length(display_name) between 1 and 32 and octet_length(display_name)<=96
    and display_name !~ '[[:cntrl:]]'),
  created_at timestamptz not null default now()
);
alter table public.primary_daily_signed_guest_names enable row level security;
revoke all on public.primary_daily_signed_guest_names from public,anon,authenticated,service_role;
grant select on public.primary_daily_signed_guest_names to service_role;

-- Prevent the old bearer-by-ID naming path (including application rollback)
-- from manufacturing a legacy entry for a signed result.
create function public.guard_primary_signed_legacy_name() returns trigger
language plpgsql security invoker set search_path='' as $guard$
begin
  if new.submission_id like 'primary-signed-%' then
    raise exception 'Signed Primary naming authority required' using errcode='23514';
  end if;
  return new;
end
$guard$;
revoke all on function public.guard_primary_signed_legacy_name() from public,anon,authenticated,service_role;
grant execute on function public.guard_primary_signed_legacy_name() to service_role;
create trigger primary_signed_legacy_name_guard before insert or update on public.daily_nine_leaderboard_entries
for each row execute function public.guard_primary_signed_legacy_name();

-- The private server verifies the browser credential, never accepts a digest
-- from request JSON. No signed-account or deleted-account receipt is nameable.
create function public.name_primary_daily_signed_guest(p_submission_id text,p_browser_digest text,p_display_name text)
returns text language plpgsql security definer set search_path='' as $name$
declare v_name text;
begin
  if p_browser_digest is null or p_browser_digest !~ '^[0-9a-f]{64}$'
    or p_display_name is null or p_display_name<>btrim(p_display_name)
    or char_length(p_display_name) not between 1 and 32 or octet_length(p_display_name)>96
    or p_display_name ~ '[[:cntrl:]]'
    or not exists(select 1 from public.primary_daily_signed_completions c
      where c.submission_id=p_submission_id and c.eligible and c.purpose='ranked'
        and not c.account_bound and c.browser_digest=p_browser_digest)
  then return 'not_eligible'; end if;
  insert into public.primary_daily_signed_guest_names(submission_id,display_name)
    values(p_submission_id,p_display_name) on conflict do nothing returning display_name into v_name;
  if found then return 'created'; end if;
  select n.display_name into v_name from public.primary_daily_signed_guest_names n where n.submission_id=p_submission_id;
  if v_name is null then raise exception 'Signed Primary name unavailable'; end if;
  return case when v_name=p_display_name then 'existing' else 'conflict' end;
end
$name$;
revoke all on function public.name_primary_daily_signed_guest(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.name_primary_daily_signed_guest(text,text,text) to service_role;

-- Separate service-only reader: the trusted server supplies a freshly verified
-- account UUID or validated browser digest (neither is public request input).
-- No arbitrary signed submission ID can mark an own row. Account priority
-- permits cross-device lookup; guest rank is scoped to the guest browser.
create function public.daily_nine_primary_signed_leaderboard(
  p_puzzle_id text,p_puzzle_date date,p_puzzle_number integer,p_ruleset_version text,
  p_account_id uuid,p_browser_digest text,p_automatic_cutover date
)
returns table(display_name text,points numeric,rank_number bigint,is_own_entry boolean,
  total_entries bigint,has_stored_name boolean)
language sql stable security invoker set search_path='' as $read$
  with eligible as (
    select r.submission_id,r.created_at,(r.summary->>'points')::numeric as points,
      case when c.account_bound then
        case when p.show_anonymous is false then coalesce(p.display_alias,'Anonymous') else 'Anonymous' end
      else coalesce(n.display_name,'Anonymous') end as display_name,
      (c.account_bound or n.submission_id is not null) as has_stored_name,
      case when p_account_id is not null then c.account_id is not null and c.account_id=p_account_id
        else not c.account_bound and p_browser_digest is not null
          and p_browser_digest ~ '^[0-9a-f]{64}$' and c.browser_digest=p_browser_digest end as own
    from public.daily_completed_results r
    join public.primary_daily_signed_completions c on c.submission_id=r.submission_id
      and c.puzzle_id=r.puzzle_id and c.puzzle_date=r.puzzle_date and c.ruleset_version=r.ruleset_version
      and c.eligible and c.purpose='ranked' and c.result_row=(to_jsonb(r)-'created_at')
    join public.primary_daily_signed_policy s on s.singleton and s.cutover_date is not null
      and r.puzzle_date>=s.cutover_date
    left join public.account_profiles p on p.account_id=c.account_id
    left join public.primary_daily_signed_guest_names n on n.submission_id=c.submission_id
    where r.puzzle_id=p_puzzle_id and r.puzzle_date=p_puzzle_date and r.puzzle_number=p_puzzle_number
      and r.ruleset_version=p_ruleset_version and p_ruleset_version='points-v4'
      and p_automatic_cutover is not null and isfinite(p_automatic_cutover)
      and p_puzzle_date>=p_automatic_cutover
      and p_puzzle_date<=(now() at time zone 'America/Los_Angeles')::date
  ), ranked as (
    select e.*,rank() over(order by e.points desc) as rank_number,
      row_number() over(order by e.points desc,e.created_at,e.submission_id) as display_order,
      count(*) over() as total_entries from eligible e
  )
  select r.display_name,r.points,r.rank_number,r.own,r.total_entries,r.has_stored_name
    from ranked r where r.display_order<=10 or r.own order by r.display_order;
$read$;
revoke all on function public.daily_nine_primary_signed_leaderboard(text,date,integer,text,uuid,text,date)
  from public,anon,authenticated,service_role;
grant execute on function public.daily_nine_primary_signed_leaderboard(text,date,integer,text,uuid,text,date) to service_role;


-- Exact source: supabase/drafts/custom_account_name_projection.sql (ab253e91493ba5c8ad914317c7439e4b3f8eb1ed)
-- DRAFT ONLY: use the same account profile for Custom and Daily names.
-- Preserve the admitted score population, browser capability, and creator gate.
-- No new canonical result facts, backfill or account claims.
create view public.custom_lineup_v2_result_display_projection
with (security_invoker=true) as
select r.submission_id,
  case when a.result_account_bound then
    case when p.show_anonymous is false and p.display_alias is not null then 'named' else 'anonymous' end
  else d.display_mode end as display_mode,
  case when a.result_account_bound then
    case when p.show_anonymous is false then p.display_alias else null end
  else d.display_name end as display_name
from public.custom_nine_completed_results r
join public.custom_nine_attempt_states a on a.attempt_id::text=r.submission_id
  and a.challenge_id=r.challenge_id and a.status='completed'
  and a.terminal_at_bats=r.completed_at_bats and a.creator_seen is false
left join public.custom_result_account_links l on l.submission_id=r.submission_id
  and l.account_id=a.result_account_id and a.result_account_bound
  and a.result_account_verified_revision=a.revision
left join public.account_profiles p on p.account_id=l.account_id
left join public.custom_lineup_v2_completion_displays d on d.submission_id=r.submission_id
where r.schema_version=2 and r.ruleset_version='points-v4'
  and (a.result_account_bound or d.submission_id is not null);
revoke all on public.custom_lineup_v2_result_display_projection from public,anon,authenticated,service_role;
grant select on public.custom_lineup_v2_result_display_projection to service_role;
comment on view public.custom_lineup_v2_result_display_projection is
  'Private presentation projection. Bound or tombstoned account results never use a per-game guest name. No new authority or population membership.';

create or replace function public.custom_lineup_v2_competitive_snapshot_v1(
  p_challenge_id text, p_browser_key_digest text
)
returns jsonb language sql stable security invoker set search_path = ''
as $function$
with eligible as materialized (
  select * from public.custom_lineup_v2_eligible_scores_v1(p_challenge_id)
), own as (
  select e.* from eligible e
  join public.custom_nine_attempt_states ledger
    on ledger.challenge_id = p_challenge_id
   and ledger.browser_key_digest = p_browser_key_digest
   and ledger.attempt_id::text = e.submission_id
   and ledger.creator_seen is false
), peers as (
  select e.* from eligible e cross join own
  where e.submission_id <> own.submission_id
), buckets as (
  select 0::integer as slot, points, count(*) as result_count from peers group by points
  union all
  select s.slot::integer, s.points, count(*)
  from peers cross join lateral unnest(peers.slot_points) with ordinality as s(points,slot)
  group by s.slot,s.points
), ranked as (
  select e.*, rank() over (order by e.points desc) as place from eligible e
), top_rows as (
  select r.place,r.points,r.created_at,r.submission_id,
    case when d.display_mode = 'named' then d.display_name else null end as display_name,
    r.submission_id = own.submission_id as is_self
  from ranked r cross join own
  left join public.custom_lineup_v2_result_display_projection d on d.submission_id = r.submission_id
  order by r.points desc,r.created_at,r.submission_id limit 50
)
select jsonb_build_object(
  'atBatCount',cardinality(own.slot_points),
  'ownPoints',own.points,
  'ownDisplayName',(select case when d.display_mode = 'named' then d.display_name else null end
    from public.custom_lineup_v2_result_display_projection d where d.submission_id = own.submission_id),
  'ownRank',(select place from ranked where submission_id = own.submission_id),
  'eligibleCount',(select count(*) from eligible),
  'buckets',coalesce((select jsonb_agg(jsonb_build_object(
    'pitchNumber',slot,'points',points,'count',result_count) order by slot,points) from buckets),'[]'::jsonb),
  'leaderboard',coalesce((select jsonb_agg(jsonb_build_object(
    'rank',place,'points',points,'displayName',display_name,'isSelf',is_self)
    order by points desc,created_at,submission_id) from top_rows),'[]'::jsonb)
) from own;
$function$;
revoke all on function public.custom_lineup_v2_competitive_snapshot_v1(text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.custom_lineup_v2_competitive_snapshot_v1(text,text) to service_role;

-- Active play uses the same completed guest cohort as postgame. A durable
-- noncreator reservation is sufficient to read aggregates, including zero peers.
create or replace function public.custom_lineup_v2_active_comparison_v1(
  p_challenge_id text, p_browser_key_digest text
)
returns jsonb language sql stable security invoker set search_path = ''
as $function$
with own as materialized (
  select ledger.attempt_id::text as submission_id,
    jsonb_array_length(issued.canonical_player_ids) as at_bat_count
  from public.custom_nine_attempt_states ledger
  join public.custom_nine_issued_challenges issued on issued.puzzle_id = ledger.challenge_id
  where ledger.challenge_id = p_challenge_id and ledger.browser_key_digest = p_browser_key_digest
    and ledger.creator_seen is false
    and issued.schema_version = 2 and issued.ruleset_version = 'points-v4'
), peers as materialized (
  select e.* from own
  cross join lateral public.custom_lineup_v2_eligible_scores_v1(p_challenge_id) e
  where e.submission_id <> own.submission_id
), buckets as (
  select 0::integer as slot, points, count(*) as result_count from peers group by points
  union all
  select s.slot::integer, s.points, count(*) as result_count
  from peers cross join lateral unnest(peers.slot_points) with ordinality as s(points,slot)
  group by s.slot,s.points
), top_rows as (
  select rank() over (order by peers.points desc) as place,
    peers.points, peers.created_at, peers.submission_id,
    case when d.display_mode = 'named' then d.display_name end as display_name
  from peers left join public.custom_lineup_v2_result_display_projection d
    on d.submission_id = peers.submission_id
  order by peers.points desc, peers.created_at, peers.submission_id
  limit 10
)
select jsonb_build_object(
  'atBatCount', own.at_bat_count,
  'peerCount', (select count(*) from peers),
  'buckets', coalesce((select jsonb_agg(jsonb_build_object(
    'pitchNumber', slot, 'points', points, 'count', result_count) order by slot, points)
    from buckets), '[]'::jsonb),
  'leaderboard', coalesce((select jsonb_agg(jsonb_build_object(
    'rank', place, 'points', points, 'displayName', display_name, 'isSelf', false)
    order by points desc, created_at, submission_id) from top_rows), '[]'::jsonb)
) from own;
$function$;
revoke all on function public.custom_lineup_v2_active_comparison_v1(text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.custom_lineup_v2_active_comparison_v1(text,text) to service_role;

create or replace function public.read_custom_lineup_v2_completion_display(
  p_challenge_id text,
  p_browser_key_digest text
)
returns table (display_mode text, display_name text)
language plpgsql
volatile
security invoker
set search_path = ''
as $function$
declare
  v_attempt public.custom_nine_attempt_states%rowtype;
  v_count integer;
begin
  -- Never disclose whether another browser/challenge has completed a score.
  if p_challenge_id is null
    or p_challenge_id !~ '^custom-lineup-v2-[0-9a-f-]{36}$'
    or p_browser_key_digest is null
    or p_browser_key_digest !~ '^[0-9a-f]{64}$' then
    return;
  end if;

  -- Same lock order as completion admission, sticky creator marker and
  -- display write: avoid racing a new exclusion across a read/return boundary.
  select * into v_attempt
  from public.custom_nine_attempt_states a
  where a.challenge_id = p_challenge_id
    and a.browser_key_digest = p_browser_key_digest
  for update;
  if not found or v_attempt.creator_seen
    or v_attempt.status <> 'completed'
    or v_attempt.completed_at is null
    or jsonb_typeof(v_attempt.terminal_at_bats) is distinct from 'array' then
    return;
  end if;
  v_count := jsonb_array_length(v_attempt.terminal_at_bats);
  if v_count not between 1 and 10 then return; end if;

  return query
    select d.display_mode, d.display_name
    from public.custom_lineup_v2_result_display_projection d
    join public.custom_nine_completed_results r
      on r.submission_id = d.submission_id
      and r.challenge_id = p_challenge_id
      and r.schema_version = 2
      and r.ruleset_version = 'points-v4'
      and r.completed_at_bats = v_attempt.terminal_at_bats
    where d.submission_id = v_attempt.attempt_id::text
      -- Mirror the writer's score-integrity gate even after an approved name
      -- was saved: corrupt awarded-point totals must fail closed on readback.
      and (r.summary ->> 'points')::numeric = (
        select coalesce(sum(ab.awarded_points), 0)
        from public.custom_nine_at_bat_results ab
        where ab.attempt_id = v_attempt.attempt_id::text
          and ab.challenge_id = p_challenge_id
          and ab.schema_version = 2
          and ab.ruleset_version = 'points-v4'
      )
      and (select count(*) from public.custom_nine_at_bat_results ab
        where ab.attempt_id = v_attempt.attempt_id::text
          and ab.challenge_id = p_challenge_id
          and ab.schema_version = 2
          and ab.ruleset_version = 'points-v4') = v_count
      and not exists (
        select 1 from jsonb_array_elements(v_attempt.terminal_at_bats)
          with ordinality as fact(value, slot)
        left join public.custom_nine_at_bat_results ab
          on ab.attempt_id = v_attempt.attempt_id::text
          and ab.challenge_id = p_challenge_id
          and ab.schema_version = 2
          and ab.ruleset_version = 'points-v4'
          and ab.pitch_number = fact.slot::integer
        where ab.attempt_id is null
          or ab.initials is distinct from fact.value ->> 'initials'
          or ab.outcome is distinct from fact.value ->> 'outcome'
          or ab.hints_revealed is distinct from (fact.value ->> 'hintsRevealed')::smallint
          or ab.wrong_guesses is distinct from (fact.value ->> 'wrongGuesses')::smallint
          or ab.resolution is distinct from fact.value ->> 'resolution'
      );
end;
$function$;

revoke all on function public.read_custom_lineup_v2_completion_display(
  text, text
) from public, anon, authenticated, service_role;
grant execute on function public.read_custom_lineup_v2_completion_display(
  text, text
) to service_role;

comment on function public.read_custom_lineup_v2_completion_display(
  text, text
) is
  'Service-role-only, challenge-and-browser-key scoped first-result display readback. Locks same attempt as creator exclusion and admission. Returns only named/Anonymous text; no score, ID, clue or public access. Requires separately verified signed cookie and default-OFF HTTP gates.';

create or replace function public.record_custom_lineup_v2_completion_display(
  p_challenge_id text,
  p_browser_key_digest text,
  p_display_mode text,
  p_display_name text
)
returns table (created boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  v_attempt public.custom_nine_attempt_states%rowtype;
  v_count integer;
  v_created integer;
  v_existing_mode text;
  v_existing_name text;
begin
  -- Validate names and intent before touching private data. Server callers
  -- must additionally run parseCompletionDisplayName (JS UTF-16 policy).
  if p_challenge_id is null
    or p_challenge_id !~ '^custom-lineup-v2-[0-9a-f-]{36}$'
    or p_browser_key_digest is null
    or p_browser_key_digest !~ '^[0-9a-f]{64}$'
    or p_display_mode is null
    or not (p_display_mode in ('named', 'anonymous'))
    or (p_display_mode = 'anonymous' and p_display_name is not null)
    or (p_display_mode = 'named' and (
      p_display_name is null or p_display_name <> btrim(p_display_name)
      or char_length(p_display_name) not between 1 and 32
      or octet_length(p_display_name) > 96
      or p_display_name ~ '[[:cntrl:]]'
    )) then
    raise exception 'Invalid Custom completion display choice.'
      using errcode = '22023';
  end if;

  -- Exact challenge-scoped random browser capability; never accept a caller-
  -- supplied submission_id. Serialize with the pre-existing admission RPC
  -- and sticky creator recognition under the SAME attempt row lock.
  select * into v_attempt
  from public.custom_nine_attempt_states a
  where a.challenge_id = p_challenge_id
    and a.browser_key_digest = p_browser_key_digest
  for update;
  if not found
    or v_attempt.creator_seen
    or v_attempt.result_account_bound
    or v_attempt.status <> 'completed'
    or v_attempt.completed_at is null
    or jsonb_typeof(v_attempt.terminal_at_bats) is distinct from 'array' then
    raise exception 'Custom completion display is not eligible.'
      using errcode = '22023';
  end if;
  v_count := jsonb_array_length(v_attempt.terminal_at_bats);
  if v_count not between 1 and 10
    or not exists (
      select 1 from public.custom_nine_completed_results result
      where result.submission_id = v_attempt.attempt_id::text
        and result.challenge_id = p_challenge_id
        and result.schema_version = 2
        and result.ruleset_version = 'points-v4'
        and result.completed_at_bats = v_attempt.terminal_at_bats
        -- A matching terminal fact does not by itself establish the accepted
        -- awarded-point sum. Defense in depth against a privileged partial or
        -- inconsistent score insertion that bypassed the atomic admission RPC.
        and (result.summary ->> 'points')::numeric = (
          select coalesce(sum(ab.awarded_points), 0)
          from public.custom_nine_at_bat_results ab
          where ab.attempt_id = v_attempt.attempt_id::text
            and ab.challenge_id = p_challenge_id
            and ab.schema_version = 2
            and ab.ruleset_version = 'points-v4'
        )
    )
    or (select count(*) from public.custom_nine_at_bat_results ab
      where ab.attempt_id = v_attempt.attempt_id::text
        and ab.challenge_id = p_challenge_id
        and ab.schema_version = 2
        and ab.ruleset_version = 'points-v4') <> v_count
    or exists (
      select 1
      from jsonb_array_elements(v_attempt.terminal_at_bats)
        with ordinality as fact(value, slot)
      left join public.custom_nine_at_bat_results ab
        on ab.attempt_id = v_attempt.attempt_id::text
        and ab.challenge_id = p_challenge_id
        and ab.schema_version = 2
        and ab.ruleset_version = 'points-v4'
        and ab.pitch_number = fact.slot::integer
      where ab.attempt_id is null
        or ab.initials is distinct from fact.value ->> 'initials'
        or ab.outcome is distinct from fact.value ->> 'outcome'
        or ab.hints_revealed is distinct from (fact.value ->> 'hintsRevealed')::smallint
        or ab.wrong_guesses is distinct from (fact.value ->> 'wrongGuesses')::smallint
        or ab.resolution is distinct from fact.value ->> 'resolution'
    ) then
    raise exception 'Custom completion display requires an admitted first result.'
      using errcode = '22023';
  end if;

  insert into public.custom_lineup_v2_completion_displays (
    submission_id, display_mode, display_name
  ) values (v_attempt.attempt_id::text, p_display_mode, p_display_name)
  on conflict (submission_id) do nothing;
  get diagnostics v_created = row_count;

  if v_created = 1 then
    return query select true;
    return;
  end if;

  select d.display_mode, d.display_name
    into v_existing_mode, v_existing_name
  from public.custom_lineup_v2_completion_displays d
  where d.submission_id = v_attempt.attempt_id::text;
  if not found
    or v_existing_mode is distinct from p_display_mode
    or v_existing_name is distinct from p_display_name then
    raise exception 'Conflicting Custom completion display choice.'
      using errcode = '23505';
  end if;
  return query select false;
end;
$function$;

revoke all on function public.record_custom_lineup_v2_completion_display(
  text, text, text, text
) from public, anon, authenticated, service_role;
grant execute on function public.record_custom_lineup_v2_completion_display(
  text, text, text, text
) to service_role;

comment on function public.record_custom_lineup_v2_completion_display(
  text, text, text, text
) is
  'Service-only SECURITY DEFINER, challenge-and-browser-bound first-write-wins display/Anonymous choice. Caller has EXECUTE but no direct table INSERT. Locks the first-attempt row, checks full admission and returns only created status. No public HTTP, account nickname or scoring admission.';


-- Exact source: supabase/drafts/custom_account_competition_admission.sql (0c4ee45ae24940fe44e7cfaded89a38995c496cb)
-- DRAFT ONLY. Preserve all existing admitted results. Apply a first committed
-- account+lineup+ruleset competition decision only to new verified links.
-- Canonical completion facts remain intact for private history.
create table public.custom_account_competition_admissions (
  submission_id text primary key references public.custom_nine_completed_results(submission_id) on delete restrict,
  account_id uuid references auth.users(id) on delete set null,
  challenge_id text not null references public.custom_nine_issued_challenges(puzzle_id) on delete restrict,
  ruleset_version text not null check (ruleset_version='points-v4'),
  admitted boolean not null
);
create unique index custom_account_one_competitive_winner
  on public.custom_account_competition_admissions(account_id,challenge_id,ruleset_version)
  where admitted and account_id is not null;
alter table public.custom_account_competition_admissions enable row level security;
revoke all on public.custom_account_competition_admissions from public,anon,authenticated,service_role;
grant select,insert on public.custom_account_competition_admissions to service_role;

-- Runs within the existing result/link/at-bat admission transaction. A unique
-- index, not a read-then-write assumption, arbitrates simultaneous new winners.
-- Existing linked results are grandfathered: do not change their ranking, but
-- do not award that account an additional competitive entry after installation.
create function public.classify_custom_account_completion()
returns trigger language plpgsql security invoker set search_path='' as $classify$
declare v_challenge text; v_ruleset text;
begin
  select r.challenge_id,r.ruleset_version into strict v_challenge,v_ruleset
    from public.custom_nine_completed_results r
    where r.submission_id=new.submission_id and r.schema_version=2 and r.ruleset_version='points-v4';
  if not exists (
    select 1 from public.custom_result_account_links l
    join public.custom_nine_completed_results r on r.submission_id=l.submission_id
    left join public.custom_account_competition_admissions c on c.submission_id=l.submission_id
    where l.account_id=new.account_id and l.submission_id<>new.submission_id
      and r.challenge_id=v_challenge and r.ruleset_version=v_ruleset
      and r.schema_version=2 and (c.admitted is true or c.submission_id is null)
  ) then
    insert into public.custom_account_competition_admissions(submission_id,account_id,challenge_id,ruleset_version,admitted)
    values(new.submission_id,new.account_id,v_challenge,v_ruleset,true)
    on conflict (account_id,challenge_id,ruleset_version) where admitted and account_id is not null do nothing;
    if found then return new; end if;
  end if;
  insert into public.custom_account_competition_admissions(submission_id,account_id,challenge_id,ruleset_version,admitted)
    values(new.submission_id,new.account_id,v_challenge,v_ruleset,false);
  return new;
end
$classify$;
revoke all on function public.classify_custom_account_completion() from public,anon,authenticated,service_role;
grant execute on function public.classify_custom_account_completion() to service_role;
create trigger custom_account_completion_classification after insert on public.custom_result_account_links
for each row execute function public.classify_custom_account_completion();

create or replace function public.custom_lineup_v2_eligible_scores_v1(p_challenge_id text)
returns table (submission_id text, points numeric, slot_points numeric[], created_at timestamptz)
language sql stable security invoker set search_path = ''
as $function$
with scored as materialized (
  select ab.attempt_id, count(*) as n, sum(ab.awarded_points) as total,
    array_agg(ab.awarded_points order by ab.pitch_number) as slot_points,
    jsonb_agg(jsonb_build_object(
      'pitchNumber',ab.pitch_number,'initials',ab.initials,'outcome',ab.outcome,
      'hintsRevealed',ab.hints_revealed,'wrongGuesses',ab.wrong_guesses,
      'resolution',ab.resolution) order by ab.pitch_number) as facts
  from public.custom_nine_at_bat_results ab
  where ab.challenge_id = p_challenge_id
    and ab.schema_version = 2 and ab.ruleset_version = 'points-v4'
  group by ab.attempt_id
), valid_completed as materialized (
  select done.submission_id, (done.summary ->> 'points')::numeric as points,
         done.completed_at_bats, done.created_at
  from public.custom_nine_completed_results done
  join public.custom_nine_issued_challenges issued
    on issued.puzzle_id = done.challenge_id
   and issued.schema_version = 2 and issued.ruleset_version = 'points-v4'
  where done.challenge_id = p_challenge_id
    and done.schema_version = 2 and done.ruleset_version = 'points-v4'
    and not exists (select 1 from public.custom_account_competition_admissions c
      where c.submission_id=done.submission_id and not c.admitted)
    and jsonb_array_length(done.completed_at_bats) = jsonb_array_length(issued.canonical_player_ids)
), noncreator as materialized (
  select ledger.attempt_id::text as submission_id,ledger.terminal_at_bats
  from public.custom_nine_attempt_states ledger
  where ledger.challenge_id = p_challenge_id
    and ledger.creator_seen is false and ledger.status = 'completed'
    and ledger.completed_at is not null
)
select done.submission_id,done.points,scored.slot_points,done.created_at
from valid_completed done
join noncreator ledger
  on ledger.submission_id = done.submission_id
 and ledger.terminal_at_bats = done.completed_at_bats
join scored on scored.attempt_id = done.submission_id
where scored.n = jsonb_array_length(done.completed_at_bats)
  and scored.total = done.points and scored.facts = done.completed_at_bats;
$function$;
revoke all on function public.custom_lineup_v2_eligible_scores_v1(text)
  from public, anon, authenticated, service_role;
grant execute on function public.custom_lineup_v2_eligible_scores_v1(text) to service_role;



-- Exact source: supabase/drafts/account_game_results.sql (6053dcb61239d8d3846eb753535423a7502f69d8)
-- DRAFT: one account history read contract, not a new result store.
-- Each underlying gameplay authority retains its immutable terminal facts.
-- The server supplies the freshly verified account UUID. No public EXECUTE.
create function public.read_account_game_results_v1(
  p_account_id uuid, p_before_at timestamptz default null,
  p_before_source text default null, p_before_result_id text default null,
  p_lineup_id text default null
)
returns table (
  result_source text, result_id text, lineup_id text, lineup_date date,
  ruleset_version text, recorded_at timestamptz, points numeric,
  maximum_points numeric, lineup_length integer, strikeouts integer,
  population_admitted boolean, lineup_title text, lineup_number integer,
  terminal_facts jsonb, strike_limit integer, history_games bigint, history_points numeric,
  history_maximum_points numeric, history_at_bats bigint, history_strikeouts bigint
)
language sql stable security invoker set search_path='' as $read$
  with owned as (
    select 'custom_v2'::text as result_source, r.submission_id as result_id,
      r.challenge_id as lineup_id, null::date as lineup_date, r.ruleset_version,
      r.created_at as recorded_at, r.summary, coalesce(admission.admitted,true) as population_admitted,
      coalesce(i.display_title,'Custom Lineup') as lineup_title, null::integer as lineup_number,
      r.completed_at_bats as terminal_facts, coalesce(i.strike_limit,3)::integer as strike_limit
    from public.custom_result_account_links l
    join public.custom_nine_completed_results r on r.submission_id=l.submission_id
    left join public.custom_account_competition_admissions admission on admission.submission_id=r.submission_id
    join public.custom_nine_issued_challenges i on i.puzzle_id=r.challenge_id and i.schema_version=2
      and i.ruleset_version=r.ruleset_version
    where l.account_id=p_account_id and r.schema_version=2
      and (p_lineup_id is null or r.challenge_id=p_lineup_id)
    union all
    select 'primary_signed'::text, c.submission_id, c.puzzle_id,c.puzzle_date,
      c.ruleset_version,c.created_at,c.result_row->'summary',c.eligible,
      'Daily Nine'::text,(c.result_row->>'puzzle_number')::integer,c.result_row->'completed_at_bats',3
    from public.primary_daily_signed_completions c
    where c.account_id=p_account_id and c.account_bound
      and (p_lineup_id is null or c.puzzle_id=p_lineup_id)
  ), totals as (
    select count(*) as games, coalesce(sum((summary->>'points')::numeric),0) as points,
      coalesce(sum((summary->>'maximumPoints')::numeric),0) as maximum_points,
      coalesce(sum((summary->>'totalAtBats')::integer),0) as at_bats,
      coalesce(sum((summary->>'strikeouts')::integer),0) as strikeouts
    from owned
  )
  select o.result_source,o.result_id,o.lineup_id,o.lineup_date,o.ruleset_version,o.recorded_at,
    (o.summary->>'points')::numeric,(o.summary->>'maximumPoints')::numeric,
    (o.summary->>'totalAtBats')::integer,(o.summary->>'strikeouts')::integer,o.population_admitted,
    o.lineup_title,o.lineup_number,o.terminal_facts,o.strike_limit,t.games,t.points,t.maximum_points,t.at_bats,t.strikeouts
  from owned o cross join totals t
  where p_account_id is not null and (p_lineup_id is null or
    (p_before_at is null and p_before_source is null and p_before_result_id is null)) and (
    (p_before_at is null and p_before_source is null and p_before_result_id is null)
    or (p_before_at is not null and isfinite(p_before_at)
      and p_before_source in ('custom_v2','primary_signed')
      and p_before_result_id is not null
      and (o.recorded_at,o.result_source,o.result_id)<(p_before_at,p_before_source,p_before_result_id))
  )
  order by case when p_lineup_id is not null then o.population_admitted end desc,
    o.recorded_at desc,o.result_source desc,o.result_id desc
  limit case when p_lineup_id is null then 51 else 1 end;
$read$;
revoke all on function public.read_account_game_results_v1(uuid,timestamptz,text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.read_account_game_results_v1(uuid,timestamptz,text,text,text) to service_role;
comment on function public.read_account_game_results_v1(uuid,timestamptz,text,text,text) is
  'Private cross-lineup account history. Only verified immutable ownership. Population admission is not current public leaderboard eligibility. No account IDs, browser digests or hidden answers returned.';

-- DRAFT: exact completed account readback across devices. Resolve the internal
-- browser capability inside SQL only, through the same verified result link,
-- terminal facts and eligibility authority; never expose or mint the digest.
create function public.read_account_custom_completed_snapshot_v1(
  p_account_id uuid,p_challenge_id text,p_submission_id text
) returns jsonb language sql stable security invoker set search_path='' as $snapshot$
  select public.custom_lineup_v2_competitive_snapshot_v1(r.challenge_id,a.browser_key_digest)
  from public.custom_result_account_links l
  join public.custom_nine_completed_results r on r.submission_id=l.submission_id
  join public.custom_nine_attempt_states a on a.attempt_id::text=r.submission_id
    and a.challenge_id=r.challenge_id and a.status='completed' and a.completed_at is not null
    and a.terminal_at_bats=r.completed_at_bats and a.creator_seen is false
    and a.result_account_bound and a.result_account_id=l.account_id
    and a.result_account_verified_revision=a.revision
  where l.account_id=p_account_id and r.challenge_id=p_challenge_id
    and r.submission_id=p_submission_id and r.schema_version=2 and r.ruleset_version='points-v4'
    and exists (select 1 from public.custom_lineup_v2_eligible_scores_v1(p_challenge_id) e
      where e.submission_id=r.submission_id);
$snapshot$;
revoke all on function public.read_account_custom_completed_snapshot_v1(uuid,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.read_account_custom_completed_snapshot_v1(uuid,text,text) to service_role;
