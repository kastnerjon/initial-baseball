-- DRAFT: one account history read contract, not a new result store.
-- Each underlying gameplay authority retains its immutable terminal facts.
-- The server supplies the freshly verified account UUID. No public EXECUTE.
create function public.read_account_game_results_v1(
  p_account_id uuid, p_before_at timestamptz default null,
  p_before_source text default null, p_before_result_id text default null
)
returns table (
  result_source text, result_id text, lineup_id text, lineup_date date,
  ruleset_version text, recorded_at timestamptz, points numeric,
  maximum_points numeric, lineup_length integer, strikeouts integer,
  population_admitted boolean
)
language sql stable security invoker set search_path='' as $read$
  with owned as (
    select 'custom_v2'::text as result_source, r.submission_id as result_id,
      r.challenge_id as lineup_id, null::date as lineup_date, r.ruleset_version,
      r.created_at as recorded_at, r.summary, true as population_admitted
    from public.custom_result_account_links l
    join public.custom_nine_completed_results r on r.submission_id=l.submission_id
    where l.account_id=p_account_id and r.schema_version=2
    union all
    select 'primary_signed'::text, c.submission_id, c.puzzle_id,c.puzzle_date,
      c.ruleset_version,c.created_at,c.result_row->'summary',c.eligible
    from public.primary_daily_signed_completions c
    where c.account_id=p_account_id and c.account_bound
  )
  select o.result_source,o.result_id,o.lineup_id,o.lineup_date,o.ruleset_version,o.recorded_at,
    (o.summary->>'points')::numeric,(o.summary->>'maximumPoints')::numeric,
    (o.summary->>'totalAtBats')::integer,(o.summary->>'strikeouts')::integer,o.population_admitted
  from owned o
  where p_account_id is not null and (
    (p_before_at is null and p_before_source is null and p_before_result_id is null)
    or (p_before_at is not null and isfinite(p_before_at)
      and p_before_source in ('custom_v2','primary_signed')
      and p_before_result_id is not null
      and (o.recorded_at,o.result_source,o.result_id)<(p_before_at,p_before_source,p_before_result_id))
  )
  order by o.recorded_at desc,o.result_source desc,o.result_id desc
  limit 51;
$read$;
revoke all on function public.read_account_game_results_v1(uuid,timestamptz,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.read_account_game_results_v1(uuid,timestamptz,text,text) to service_role;
comment on function public.read_account_game_results_v1(uuid,timestamptz,text,text) is
  'Private cross-lineup account history. Only verified immutable ownership. Population admission is not current public leaderboard eligibility. No account IDs, browser digests or hidden answers returned.';
