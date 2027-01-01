-- Retirement is a permanent admission decision. Keep issuance, receipts and all
-- attempts (including revision zero) available to their existing readers.
set local lock_timeout = '500ms';
set local statement_timeout = '15s';

create table public.custom_lineup_retirements (
  puzzle_id text primary key references public.custom_nine_issued_challenges(puzzle_id),
  -- Supplied only by the verified server. Account removal must not reopen a link.
  owner_id uuid references auth.users(id) on delete set null,
  retired_at timestamptz not null default clock_timestamp()
);
create index custom_lineup_retirement_owner on public.custom_lineup_retirements(owner_id);
alter table public.custom_lineup_retirements enable row level security;
revoke all on table public.custom_lineup_retirements from public, anon, authenticated, service_role;
grant select (puzzle_id), insert (puzzle_id, owner_id) on table public.custom_lineup_retirements to service_role;

-- Service inserts the exact pair ON CONFLICT (puzzle_id) DO NOTHING. BEFORE
-- INSERT validates even a retry on an existing marker. A different owner must
-- see the same failure as an unknown or legacy challenge.
create function public.validate_custom_lineup_retirement()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise exception 'Retirement needs a fresh snapshot' using errcode='40001';
  end if;
  if new.owner_id is null or not exists (
    select from public.custom_nine_issued_challenges c
    where c.puzzle_id=new.puzzle_id and c.creator_account_id=new.owner_id
      and c.schema_version=2 and c.ruleset_version='points-v4'
  ) then raise exception 'Lineup unavailable' using errcode='PT404'; end if;

  -- Take the existing publication lock first, then wait for any outstanding
  -- admission to commit or roll back. Unrelated lineups can still start.
  perform pg_advisory_xact_lock(hashtextextended('community-owner-'||new.owner_id::text,0));
  perform pg_advisory_xact_lock(hashtextextended('custom-lineup-open-'||new.puzzle_id,0));
  return new;
end;
$$;

-- This runs only for the first successful insert. Keep moderation evidence,
-- release the public title and capacity, and invalidate stale listing revisions.
create function public.unlist_retired_custom_lineup()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare next_revision integer;
begin
  update public.community_lineups set state='unlisted',revision=revision+1,changed_at=clock_timestamp()
    where puzzle_id=new.puzzle_id and state in ('pending','public')
    returning revision into next_revision;
  if found then
    insert into public.community_events(puzzle_id,revision,action)
      values(new.puzzle_id,next_revision,'unlist');
  end if;
  return null;
end;
$$;

-- Cover both reservation writers, including older deployments. The replay of
-- an existing credential and canonical selection of a pre-existing row do not
-- insert. No guard or new read on guesses, local hints, CAS or result writes.
create function public.require_open_custom_lineup()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare id text; gate bigint;
begin
  if tg_table_name='custom_nine_attempt_states' then
    id:=new.challenge_id;
    if not starts_with(id,'custom-lineup-v2-') then return new; end if;
  else
    id:=new.puzzle_id;
  end if;
  -- A volatile trigger takes a fresh snapshot AFTER the wait at READ COMMITTED.
  -- A transaction with a fixed snapshot cannot prove absence of a new marker.
  if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise exception 'Admission needs a fresh snapshot' using errcode='40001';
  end if;
  gate:=hashtextextended('custom-lineup-open-'||id,0);
  if tg_table_name='community_lineups' then
    -- A moderator may already hold the listing row needed by retirement.
    if not pg_try_advisory_xact_lock_shared(gate) then
      raise exception 'Listing changed' using errcode='40001';
    end if;
  else
    perform pg_advisory_xact_lock_shared(gate);
  end if;
  if exists (select from public.custom_lineup_retirements r where r.puzzle_id=id) then
    raise exception 'Lineup unavailable' using errcode='PT410';
  end if;
  return new;
end;
$$;

revoke all on function public.validate_custom_lineup_retirement(),
  public.unlist_retired_custom_lineup(), public.require_open_custom_lineup()
  from public, anon, authenticated, service_role;

create trigger check_lineup_retirement before insert on public.custom_lineup_retirements
  for each row execute function public.validate_custom_lineup_retirement();
create trigger unlist_on_retirement after insert on public.custom_lineup_retirements
  for each row execute function public.unlist_retired_custom_lineup();
create trigger require_open_custom_attempt before insert or update of challenge_id on public.custom_nine_attempt_states
  for each row execute function public.require_open_custom_lineup();
create trigger require_open_community_listing before insert or update of state,puzzle_id on public.community_lineups
  for each row when (new.state in ('public','pending'))
  execute function public.require_open_custom_lineup();

-- Keep the ownership predicate, search, ordering and limit in the caller.
-- An anti-join here excludes retired items BEFORE keyset pagination.
create view public.custom_lineup_creations_v1 with (security_invoker=true) as
  select c.puzzle_id,c.creator_account_id,c.issued_at,c.display_title,c.schema_version
  from public.custom_nine_issued_challenges c
  where c.schema_version=2 and c.ruleset_version='points-v4' and c.creator_account_id is not null
    and not exists (select from public.custom_lineup_retirements r where r.puzzle_id=c.puzzle_id);
revoke all on public.custom_lineup_creations_v1 from public, anon, authenticated, service_role;
grant select on public.custom_lineup_creations_v1 to service_role;

-- A stale private report link cannot restore management. Only the owned
-- selection changes from 20261227060000. Player history is independent.
create or replace function public.custom_creator_report_v1(p_puzzle_id text, p_owner uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $report$
with owned as materialized (
  select puzzle_id, display_title, issued_at, canonical_player_ids
  from public.custom_nine_issued_challenges c
  where c.puzzle_id = p_puzzle_id and exists (
    select from public.custom_lineup_creations_v1 m
    where m.puzzle_id=c.puzzle_id and m.creator_account_id=p_owner
  )
), eligible as materialized (
  select e.* from owned o
  cross join lateral public.custom_lineup_v2_eligible_scores_v1(o.puzzle_id) e
), scores as (
  select a.pitch_number, round(avg(a.awarded_points)::numeric,1) as average, count(*) as plays,
    -- Same half-point indexes as the player scorecard. No second scan or per-slot reads.
    jsonb_build_array(
      count(*) filter (where a.awarded_points=0),
      count(*) filter (where a.awarded_points=0.5),
      count(*) filter (where a.awarded_points=1), 0,
      count(*) filter (where a.awarded_points=2), 0,
      count(*) filter (where a.awarded_points=3), 0,
      count(*) filter (where a.awarded_points=4)
    ) as histogram,
    bool_and(coalesce(a.awarded_points in (0,0.5,1,2,3,4), false)) as valid
  from eligible e join public.custom_nine_at_bat_results a on a.attempt_id = e.submission_id
  where a.challenge_id = p_puzzle_id and a.schema_version = 2 and a.ruleset_version = 'points-v4'
  group by a.pitch_number
), ranked as (
  select rank() over(order by points desc) as place, points, created_at, submission_id
  from eligible order by points desc, created_at, submission_id limit 10
), leaders as (
  select r.*, case when d.display_mode='named' then d.display_name end as label
  from ranked r left join public.custom_lineup_v2_result_display_projection d
    on d.submission_id = r.submission_id
)
select jsonb_build_object(
  'username',(select display_alias from public.account_profiles where account_id=p_owner and not show_anonymous),
  'title',o.display_title,'issuedAt',o.issued_at,
  'average',(select round(avg(points)::numeric,1) from eligible),
  'total',(select count(*) from eligible),
  'players',(select jsonb_agg(jsonb_build_object(
      'id',p.id,'average',case when c.plays=(select count(*) from eligible) then c.average end,
      'histogram',case
        when not exists (select 1 from eligible) then '[0,0,0,0,0,0,0,0,0]'::jsonb
        when c.valid and c.plays=(select count(*) from eligible) then c.histogram
      end) order by p.slot)
    from jsonb_array_elements_text(o.canonical_player_ids) with ordinality as p(id,slot)
    left join scores c on c.pitch_number=p.slot),
  'leaders',coalesce((select jsonb_agg(jsonb_build_object(
    'rank',place,'points',points,'name',label) order by points desc,created_at,submission_id) from leaders),'[]'::jsonb)
) from owned o;
$report$;
revoke all on function public.custom_creator_report_v1(text,uuid) from public, anon, authenticated;
grant execute on function public.custom_creator_report_v1(text,uuid) to service_role;
