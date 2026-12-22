-- Private, prospective Custom v2 account provenance. No historical backfill.
-- Existing immutable result facts, creator exclusion, and ranking remain unchanged.
alter table public.custom_nine_attempt_states
  add column result_account_bound boolean not null default false,
  add column result_account_id uuid references auth.users(id) on delete set null,
  add column result_account_verified_revision bigint,
  add constraint custom_result_account_provenance check (
    (result_account_id is null and result_account_verified_revision is null)
    or (result_account_bound and result_account_id is not null
      and result_account_verified_revision is not null
      and result_account_verified_revision = revision)
  );
create index custom_attempt_result_account_idx
  on public.custom_nine_attempt_states(result_account_id)
  where result_account_id is not null;

-- A null owner on a previously bound attempt is a permanent tombstone.
-- Legacy/default-off writers can still play, but an unverified advance
-- invalidates the association rather than attributing their score to another person.
create function public.guard_custom_result_account_provenance()
returns trigger language plpgsql security invoker set search_path = ''
as $guard$
begin
  if tg_op = 'INSERT' then
    if new.result_account_bound and
      (new.status <> 'active' or new.revision <> 0 or new.result_account_id is null
       or new.result_account_verified_revision is distinct from new.revision
       or new.challenge_id not like 'custom-lineup-v2-%') then
      raise exception 'Invalid initial Custom account provenance.' using errcode='23514';
    end if;
    return new;
  end if;
  -- Creator exclusion is monotone for the creator's own or unbound browser
  -- attempt, not a right to disqualify a different verified player's game.
  -- Evaluate under the SAME row lock as binding/completion, including older
  -- default-off marker writers. A suppressed UPDATE returns no rows, which
  -- the existing marker adapter treats as harmless; creator preview remains.
  if not old.creator_seen and new.creator_seen
    and old.result_account_id is not null
    and not exists (
      select 1 from public.custom_nine_issued_challenges issued
      where issued.puzzle_id = old.challenge_id
        and issued.creator_account_id = old.result_account_id
    ) then
    return null;
  end if;
  if old.result_account_bound and
     (not new.result_account_bound or
       (new.result_account_id is not null and
        new.result_account_id is distinct from old.result_account_id)) then
    raise exception 'Custom account provenance cannot be reassigned.' using errcode='23514';
  end if;
  if not old.result_account_bound and new.result_account_bound and
     (old.status <> 'active' or new.revision <= old.revision
      or new.result_account_id is null
      or new.result_account_verified_revision is distinct from new.revision
      or new.challenge_id not like 'custom-lineup-v2-%') then
    raise exception 'Only an active Custom transition may bind an account.' using errcode='23514';
  end if;
  if old.result_account_bound and new.revision is distinct from old.revision and
     new.result_account_verified_revision is distinct from new.revision then
    new.result_account_id := null;
  end if;
  -- Also handles auth FK deletion without allowing a subsequent claim.
  if new.result_account_id is null then
    new.result_account_verified_revision := null;
  end if;
  return new;
end;
$guard$;
revoke all on function public.guard_custom_result_account_provenance()
  from public, anon, authenticated, service_role;
grant execute on function public.guard_custom_result_account_provenance() to service_role;
create trigger custom_result_account_provenance_guard
before insert or update on public.custom_nine_attempt_states
for each row execute function public.guard_custom_result_account_provenance();

create table public.custom_result_account_links (
  submission_id text primary key references public.custom_nine_completed_results(submission_id) on delete cascade,
  account_id uuid not null references auth.users(id) on delete cascade,
  linked_at timestamptz not null default now()
);
create index custom_result_account_links_history_idx
  on public.custom_result_account_links(account_id, linked_at desc, submission_id);
alter table public.custom_result_account_links enable row level security;
revoke all on public.custom_result_account_links from public, anon, authenticated, service_role;
grant select, insert on public.custom_result_account_links to service_role;
comment on table public.custom_result_account_links is
  'Private immutable Custom result ownership, captured during verified gameplay. No email, public lookup, backfill or ranking authority.';

-- A new result and its existing verified terminal provenance are linked in
-- the same transaction, including all existing admission/RPC rollback checks.
-- Retrying an existing result does not fire this INSERT trigger or claim it.
create function public.link_new_custom_result_account()
returns trigger language plpgsql security invoker set search_path = ''
as $link$
declare v_account uuid;
begin
  if new.schema_version <> 2 then return new; end if;
  select a.result_account_id into v_account
  from public.custom_nine_attempt_states a
  where a.attempt_id = new.submission_id::uuid
    and a.challenge_id = new.challenge_id
    and a.status = 'completed' and not a.creator_seen
    and a.result_account_bound
    and a.result_account_verified_revision = a.revision
    and a.terminal_at_bats = new.completed_at_bats;
  if v_account is not null then
    insert into public.custom_result_account_links(submission_id,account_id)
    values(new.submission_id,v_account);
  end if;
  return new;
end;
$link$;
revoke all on function public.link_new_custom_result_account()
  from public, anon, authenticated, service_role;
grant execute on function public.link_new_custom_result_account() to service_role;
create trigger custom_result_account_link_insert
after insert on public.custom_nine_completed_results
for each row execute function public.link_new_custom_result_account();
