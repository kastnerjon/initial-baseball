-- Optional, revocable per-lineup creator attribution. No auth email,
-- inferred profile name, score changes, or public discovery.
-- Source-only; requires reviewed isolated migration and activation.
create table public.custom_lineup_v2_creator_aliases (
  puzzle_id text primary key references public.custom_nine_issued_challenges(puzzle_id) on delete cascade,
  creator_account_id uuid not null references auth.users(id) on delete cascade,
  display_alias text not null check (
    display_alias=btrim(display_alias) and char_length(display_alias) between 1 and 32
    and octet_length(display_alias)<=96 and display_alias !~ '[[:cntrl:]]'
  ),
  updated_at timestamptz not null default now()
);
create index custom_v2_creator_alias_account_idx
  on public.custom_lineup_v2_creator_aliases(creator_account_id);
alter table public.custom_lineup_v2_creator_aliases enable row level security;
revoke all on public.custom_lineup_v2_creator_aliases from public, anon, authenticated, service_role;
-- Existing trusted service_role is the only writer; no new definer or browser
-- privilege. Application callers must use the owner-checked RPC, not direct DML.
grant select,insert,update,delete on public.custom_lineup_v2_creator_aliases to service_role;

create function public.read_custom_lineup_v2_metadata_v1(
  p_challenge_id text, p_creator_account_id uuid default null
) returns jsonb language sql stable security invoker set search_path = ''
as $function$
  select jsonb_build_object('title',c.display_title,'creatorAlias',a.display_alias)
  from public.custom_nine_issued_challenges c
  left join public.custom_lineup_v2_creator_aliases a
    on a.puzzle_id=c.puzzle_id and a.creator_account_id=c.creator_account_id
  where c.puzzle_id=p_challenge_id and c.schema_version=2 and c.ruleset_version='points-v4'
    and (p_creator_account_id is null or c.creator_account_id=p_creator_account_id);
$function$;
revoke all on function public.read_custom_lineup_v2_metadata_v1(text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.read_custom_lineup_v2_metadata_v1(text,uuid) to service_role;

create function public.set_custom_lineup_v2_creator_alias_v1(
  p_challenge_id text,p_creator_account_id uuid,p_display_alias text
) returns boolean language plpgsql volatile security invoker set search_path = ''
as $function$
begin
  if p_creator_account_id is null or not exists (
    select 1 from public.custom_nine_issued_challenges c
    where c.puzzle_id=p_challenge_id and c.schema_version=2 and c.ruleset_version='points-v4'
      and c.creator_account_id=p_creator_account_id
  ) then return false; end if;
  if p_display_alias is null then
    delete from public.custom_lineup_v2_creator_aliases a
    using public.custom_nine_issued_challenges c
    where a.puzzle_id=p_challenge_id and a.puzzle_id=c.puzzle_id
      and c.creator_account_id=p_creator_account_id and a.creator_account_id=p_creator_account_id;
    return true; -- idempotent removal for the verified owner
  end if;
  if p_display_alias <> btrim(p_display_alias)
    or char_length(p_display_alias) not between 1 and 32 or octet_length(p_display_alias)>96
    or p_display_alias ~ '[[:cntrl:]]'
  then return false; end if;
  insert into public.custom_lineup_v2_creator_aliases(puzzle_id,creator_account_id,display_alias)
    select c.puzzle_id,c.creator_account_id,p_display_alias
    from public.custom_nine_issued_challenges c
    where c.puzzle_id=p_challenge_id and c.schema_version=2 and c.ruleset_version='points-v4'
      and c.creator_account_id=p_creator_account_id
  on conflict(puzzle_id) do update
    set creator_account_id=excluded.creator_account_id,display_alias=excluded.display_alias,updated_at=now();
  return found;
end;
$function$;
revoke all on function public.set_custom_lineup_v2_creator_alias_v1(text,uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function public.set_custom_lineup_v2_creator_alias_v1(text,uuid,text) to service_role;
comment on table public.custom_lineup_v2_creator_aliases is
  'Voluntary per-lineup display alias, revocable and removed on account deletion. Not an account handle or verified identity; no gameplay or publication authority.';
