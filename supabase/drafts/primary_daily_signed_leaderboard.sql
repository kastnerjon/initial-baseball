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
