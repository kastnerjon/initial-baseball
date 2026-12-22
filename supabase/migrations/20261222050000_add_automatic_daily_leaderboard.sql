-- Additive/default-off projection. Existing v1 callers and named rows are unchanged.
-- Activate only after isolated QA and explicit production authorization.
create function public.daily_nine_leaderboard_v2(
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
        n.submission_id is not null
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
