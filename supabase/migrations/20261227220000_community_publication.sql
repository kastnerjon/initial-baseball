-- Publication is optional metadata. Issuance, private links and result admission do not depend on it.
create table public.community_lineups (
  puzzle_id text primary key references public.custom_nine_issued_challenges(puzzle_id),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 60 and title !~ '[<>[:cntrl:]]'),
  byline text not null check (char_length(byline) between 1 and 32 and byline !~ '[@<>[:cntrl:]]'),
  state text not null check (state in ('pending','public','unlisted','hidden')),
  revision integer not null check (revision > 0),
  changed_at timestamptz not null default clock_timestamp(),
  first_published_at timestamptz,
  check (state <> 'public' or first_published_at is not null)
);
create index community_owner on public.community_lineups(owner_id,state);
create index community_published on public.community_lineups(first_published_at desc,puzzle_id) where state='public';
create unique index community_unique_title on public.community_lineups(owner_id,lower(title))
  where state in ('pending','public');

create table public.community_reports (
  puzzle_id text not null references public.community_lineups on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  revision integer not null,
  reason text not null check (reason in ('spam','spoiler','abuse')),
  created_at timestamptz not null default clock_timestamp(),
  primary key(puzzle_id,reporter_id,revision)
);
create index community_reporter on public.community_reports(reporter_id,created_at);

-- Minimal audit. No clue data, free text, email, or network address.
create table public.community_events (
  puzzle_id text not null references public.community_lineups on delete cascade,
  revision integer not null,
  action text not null check (action in ('submit','unlist','approve','hide')),
  created_at timestamptz not null default clock_timestamp(),
  primary key(puzzle_id,revision)
);
alter table public.community_lineups enable row level security;
alter table public.community_reports enable row level security;
alter table public.community_events enable row level security;
revoke all on table public.community_lineups from public, anon, authenticated, service_role;
grant select, insert, update on table public.community_lineups to service_role;
revoke all on table public.community_reports from public, anon, authenticated, service_role;
grant select, insert on table public.community_reports to service_role;
revoke all on table public.community_events from public, anon, authenticated, service_role;
grant select, insert on table public.community_events to service_role;

-- One predicate for directory inclusion, report intake and approval. Suppress stale credit.
create view public.community_current with (security_invoker=true) as
select l.puzzle_id,l.title,l.byline,l.revision,l.first_published_at,l.state,
       jsonb_array_length(c.canonical_player_ids) as at_bats
from public.community_lineups l
join public.custom_nine_issued_challenges c
  on c.puzzle_id=l.puzzle_id and c.creator_account_id=l.owner_id and c.display_title=l.title
join public.account_profiles p on p.account_id=l.owner_id and p.display_alias=l.byline
where not p.show_anonymous and c.schema_version=2 and c.ruleset_version='points-v4'
  and l.state in ('pending','public');
revoke all on public.community_current from public,anon,authenticated,service_role;
grant select on public.community_current to service_role;

-- Only the server supplies the verified account. Client metadata is an expected preview, never authority.
create function public.community_owner_v1(
  p_puzzle text,p_owner uuid,p_action text,p_revision integer default null,
  p_title text default null,p_creator text default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_title text; v_byline text; v_state text; v_revision integer;
  v_row public.community_lineups%rowtype;
begin
  if p_action is null or p_action not in ('status','submit','unlist') then return null; end if;
  if p_action <> 'status' then
    perform pg_advisory_xact_lock(hashtextextended('community-owner-'||p_owner::text,0));
  end if;
  select c.display_title,case when not p.show_anonymous and lower(p.display_alias)<>'anonymous'
    and p.display_alias !~ '[@<>[:cntrl:]]' then p.display_alias end
  into v_title,v_byline
  from public.custom_nine_issued_challenges c left join public.account_profiles p on p.account_id=c.creator_account_id
  where c.puzzle_id=p_puzzle and c.creator_account_id=p_owner and c.schema_version=2
    and c.ruleset_version='points-v4' and c.display_title is not null;
  if not found then return null; end if;

  if p_action='status' then
    select * into v_row from public.community_lineups where puzzle_id=p_puzzle;
  else
    select * into v_row from public.community_lineups where puzzle_id=p_puzzle for update;
  end if;
  if found and v_row.owner_id<>p_owner then return null; end if;
  v_revision:=coalesce(v_row.revision,0);
  v_state:=coalesce(v_row.state,'unlisted');
  if v_state in ('pending','public') and
    (v_byline is distinct from v_row.byline or v_title<>v_row.title) then v_state:='changed'; end if;

  if p_action<>'status' then
    if v_state='hidden' then return '{"error":"blocked"}'; end if;
    if p_action='submit' and (v_byline is null or p_title is distinct from v_title or
      p_creator is distinct from v_byline) then return '{"error":"stale"}'; end if;
    -- A repeated request for the current state is a no-op. A stale write can never reverse a decision.
    if (p_action='submit' and v_state in ('unlisted','changed')) or
       (p_action='unlist' and v_state<>'unlisted') then
      if p_revision is distinct from v_revision then return '{"error":"stale"}'; end if;
      v_revision:=v_revision+1;
      if p_action='submit' then
        if (select count(*) from public.community_lineups where owner_id=p_owner
              and state='pending' and puzzle_id<>p_puzzle)>=5
          or (select count(*) from public.community_events e join public.community_lineups l using(puzzle_id)
              where l.owner_id=p_owner and e.action='submit' and e.created_at>now()-interval '24 hours')>=10
          then return '{"error":"limit"}'; end if;
        if exists(select from public.community_lineups where owner_id=p_owner
          and state in ('pending','public') and lower(title)=lower(v_title) and puzzle_id<>p_puzzle)
          then return '{"error":"duplicate"}'; end if;
        v_state:='pending';
        insert into public.community_lineups(puzzle_id,owner_id,title,byline,state,revision)
          values(p_puzzle,p_owner,v_title,v_byline,v_state,v_revision)
          on conflict (puzzle_id) do update set title=excluded.title,byline=excluded.byline,
            state=excluded.state,revision=excluded.revision,changed_at=clock_timestamp();
      else
        v_state:='unlisted';
        update public.community_lineups set state=v_state,revision=v_revision,changed_at=clock_timestamp()
          where puzzle_id=p_puzzle;
      end if;
      insert into public.community_events(puzzle_id,revision,action) values(p_puzzle,v_revision,p_action);
    end if;
  end if;
  return jsonb_build_object('title',v_title,'creator',v_byline,'state',v_state,'revision',v_revision);
end;
$$;

-- Operator only. No web route accepts a moderation decision.
create function public.moderate_community_v1(p_puzzle text,p_revision integer,p_action text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare v_state text;
begin
  if p_action is null or p_action not in ('approve','hide') then return false; end if;
  if p_action='approve' then perform pg_advisory_xact_lock(hashtextextended('community-capacity',0)); end if;
  select state into v_state from public.community_lineups where puzzle_id=p_puzzle and revision=p_revision for update;
  if not found or v_state='hidden' then return false; end if;
  if p_action='approve' then
    -- Keep the entire launch directory bounded to a single client-side snapshot.
    if v_state<>'pending' or not exists(select from public.community_current where puzzle_id=p_puzzle)
      or (select count(*) from public.community_lineups where state='public')>=50 then return false; end if;
    update public.community_lineups set state='public',revision=revision+1,changed_at=clock_timestamp(),
      first_published_at=coalesce(first_published_at,clock_timestamp()) where puzzle_id=p_puzzle;
  else
    update public.community_lineups set state='hidden',revision=revision+1,changed_at=clock_timestamp()
      where puzzle_id=p_puzzle;
  end if;
  insert into public.community_events(puzzle_id,revision,action) values(p_puzzle,p_revision+1,p_action);
  return true;
end;
$$;

create function public.report_community_v1(p_puzzle text,p_reporter uuid,p_reason text)
returns text language plpgsql security invoker set search_path='' as $$
declare v_revision integer;
begin
  if p_reason is null or p_reason not in ('spam','abuse','spoiler') or p_reporter is null then return 'invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('community-report-'||p_reporter::text,0));
  select revision into v_revision from public.community_current where puzzle_id=p_puzzle and state='public';
  if not found then return 'missing'; end if;
  if exists(select from public.community_reports where puzzle_id=p_puzzle and reporter_id=p_reporter
    and revision=v_revision) then return 'ok'; end if;
  if (select count(*) from public.community_reports where reporter_id=p_reporter
    and created_at>now()-interval '24 hours')>=10 then return 'limit'; end if;
  insert into public.community_reports(puzzle_id,reporter_id,revision,reason)
    values(p_puzzle,p_reporter,v_revision,p_reason);
  return 'ok';
end;
$$;
revoke all on function public.community_owner_v1(text,uuid,text,integer,text,text),
  public.moderate_community_v1(text,integer,text), public.report_community_v1(text,uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function public.community_owner_v1(text,uuid,text,integer,text,text),
  public.report_community_v1(text,uuid,text) to service_role;
-- Operator decisions run from a trusted SQL session. No EXECUTE grant for the web service role.
