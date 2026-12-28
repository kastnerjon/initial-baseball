-- Only the server supplies the verified account. Client metadata is an expected preview, never authority.
create function public.community_owner_v2(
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
  -- Match legacy moderator order: capacity before the target listing row.
  if p_action='submit' then
    perform pg_advisory_xact_lock(hashtextextended('community-capacity',0));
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
    if (p_action='submit' and v_state in ('unlisted','changed','pending')) or
       (p_action='unlist' and v_state<>'unlisted') then
      if p_revision is distinct from v_revision then return '{"error":"stale"}'; end if;
      v_revision:=v_revision+1;
      if p_action='submit' then
        if (select count(*) from public.community_lineups where state='public' and puzzle_id<>p_puzzle)>=50
          or (select count(*) from public.community_events e join public.community_lineups l using(puzzle_id)
              where l.owner_id=p_owner and e.action='submit' and e.created_at>now()-interval '24 hours')>=10
          then return '{"error":"limit"}'; end if;
        if exists(select from public.community_lineups where owner_id=p_owner
          and state in ('pending','public') and lower(title)=lower(v_title) and puzzle_id<>p_puzzle)
          then return '{"error":"duplicate"}'; end if;
        v_state:='public';
        insert into public.community_lineups(puzzle_id,owner_id,title,byline,state,revision,first_published_at)
          values(p_puzzle,p_owner,v_title,v_byline,v_state,v_revision,clock_timestamp())
          on conflict (puzzle_id) do update set title=excluded.title,byline=excluded.byline,
            first_published_at=coalesce(community_lineups.first_published_at,excluded.first_published_at),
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

-- Only signed-in Public saves use this entry point. Share the issuance lock with
-- ordinary Unlisted saves. A concurrent loser receives only the original receipt.
create function public.issue_community_draft_v2(
  p_account_id uuid, p_draft_id uuid, p_expected_revision integer,
  p_expected_payload jsonb, p_issued_row jsonb, p_expected_byline text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  first_save boolean;
  receipt jsonb;
  listing jsonb;
begin
  select issued_puzzle_id is null into first_save from public.account_custom_lineup_drafts
    where account_id=p_account_id and draft_id=p_draft_id and discarded_at is null for update;
  if not found then return jsonb_build_object('kind','not_found'); end if;

  receipt:=public.issue_account_custom_lineup_draft(
    p_account_id,p_draft_id,p_expected_revision,p_expected_payload,p_issued_row);
  if first_save and receipt->>'kind'='issued' then
    begin
      listing:=public.community_owner_v2(receipt->>'puzzleId',p_account_id,'submit',0,
        p_issued_row->>'display_title',p_expected_byline);
      if listing->>'state'='public' then
        return receipt || '{"submitted":true}'::jsonb;
      end if;
    exception when others then
      -- Roll back only the optional listing, preserving the immutable friend link.
      raise warning 'Optional community submission failed (%)',sqlstate;
    end;
  end if;
  return receipt;
end;
$$;
revoke all on function public.issue_community_draft_v2(uuid,uuid,integer,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.issue_community_draft_v2(uuid,uuid,integer,jsonb,jsonb,text) to service_role;


-- Only the authenticated admin handler may invoke these service functions.
create function public.admin_community_list_v1()
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(items) order by reports desc,puzzle_id),'[]'::jsonb)
  from (
    select c.puzzle_id,c.title,c.byline,c.revision,
      (select count(*) from public.community_reports r
       where r.puzzle_id=c.puzzle_id and r.revision=c.revision) as reports
    from public.community_current c where c.state='public'
    order by c.puzzle_id limit 50
  ) items;
$$;

create function public.admin_community_hide_v1(p_puzzle text,p_revision integer)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  update public.community_lineups set state='hidden',revision=revision+1,changed_at=clock_timestamp()
    where puzzle_id=p_puzzle and revision=p_revision and state='public';
  if not found then return false; end if;
  insert into public.community_events(puzzle_id,revision,action) values(p_puzzle,p_revision+1,'hide');
  return true;
end;
$$;

revoke all on function public.community_owner_v2(text,uuid,text,integer,text,text),
  public.admin_community_list_v1(), public.admin_community_hide_v1(text,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.community_owner_v2(text,uuid,text,integer,text,text),
  public.admin_community_list_v1(), public.admin_community_hide_v1(text,integer)
  to service_role;
