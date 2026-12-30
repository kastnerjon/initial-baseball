-- Stable, unguessable public handle. Never expose the private account ID or join by nickname.
-- The existing profile upsert sets only the alias, anonymity and timestamp on conflict.
set local lock_timeout='500ms';
set local statement_timeout='15s';
alter table public.account_profiles
  add column creator_key uuid not null default gen_random_uuid() unique;

-- A cursor is a position, never evidence of publication or access. Re-check eligibility
-- on every request, even when paging inside the same creator's collection.
create function public.community_browse_v1(
  p_creator_key uuid default null,
  p_search text default '',
  p_order text default 'newest',
  p_limit integer default 20,
  p_as_of timestamptz default null,
  p_after_at timestamptz default null,
  p_after_id text default null
) returns jsonb language plpgsql stable security invoker
set search_path='' set timezone='UTC' as $$
declare
  cutoff timestamptz:=coalesce(p_as_of,statement_timestamp());
  needle text;
  result jsonb;
begin
  if p_limit is null or p_limit not between 1 and 20
    or p_order is null or p_order not in ('newest','oldest')
    or p_search is null or octet_length(p_search)>400 or char_length(p_search)>100
    or not isfinite(cutoff) or cutoff>statement_timestamp()
    or (p_after_at is null)<>(p_after_id is null)
    or (p_after_at is not null and (p_as_of is null or not isfinite(p_after_at)
      or p_after_at>cutoff or p_after_id !~ '^custom-lineup-v2-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'))
    then raise exception 'Invalid community page' using errcode='22023'; end if;

  -- Literal substring matching (including % and _). Fold Latin accents like Discover.
  needle:=lower(regexp_replace(normalize(btrim(p_search),NFD),U&'[\0300-\036f]','','g'));
  with selected as materialized (
    select c.puzzle_id,c.first_published_at,c.title,c.byline,c.at_bats,p.creator_key
    from public.community_current c
    join public.community_lineups l using(puzzle_id)
    join public.account_profiles p on p.account_id=l.owner_id
    where c.state='public' and c.first_published_at<=cutoff
      and (p_creator_key is null or p.creator_key=p_creator_key)
      and (p_after_at is null or
        (c.first_published_at=p_after_at and c.puzzle_id>p_after_id) or
        (p_order='newest' and c.first_published_at<p_after_at) or
        (p_order='oldest' and c.first_published_at>p_after_at))
      and (needle='' or
        strpos(lower(regexp_replace(normalize(c.title,NFD),U&'[\0300-\036f]','','g')),needle)>0 or
        strpos(lower(regexp_replace(normalize(c.byline,NFD),U&'[\0300-\036f]','','g')),needle)>0)
    order by case when p_order='newest' then c.first_published_at end desc,
             case when p_order='oldest' then c.first_published_at end,c.puzzle_id
    limit p_limit+1
  ), page as materialized (
    select s.*,row_number() over (
      order by case when p_order='newest' then s.first_published_at end desc,
               case when p_order='oldest' then s.first_published_at end,s.puzzle_id
    ) as pos from selected s
  )
  select jsonb_build_object(
    'asOf',cutoff,
    'items',coalesce(jsonb_agg(jsonb_build_object(
      'puzzleId',a.puzzle_id,'title',a.title,'creator',a.byline,'creatorKey',a.creator_key,
      'atBats',a.at_bats,'publishedAt',a.first_published_at,
      'plays',s.plays,'weekPlays',s.week_plays,'average',s.mean
    ) order by a.pos),'[]'::jsonb),
    'nextCursor',case when exists(select from page where pos>p_limit) then
      (select jsonb_build_object('asOf',cutoff,'afterAt',first_published_at,'afterId',puzzle_id)
       from page where pos=p_limit) end
  ) into result
  from page a
  cross join lateral (
    select count(*) as plays,avg(points) as mean,
      count(*) filter (where created_at>=statement_timestamp()-interval '168 hours') as week_plays
    from public.custom_lineup_v2_eligible_scores_v1(a.puzzle_id)
    where created_at<=statement_timestamp()
  ) s
  where a.pos<=p_limit;
  return result;
end;
$$;
revoke all on function public.community_browse_v1(uuid,text,text,integer,timestamptz,timestamptz,text)
  from public,anon,authenticated,service_role;
grant execute on function public.community_browse_v1(uuid,text,text,integer,timestamptz,timestamptz,text)
  to service_role;
