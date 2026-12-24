-- Private editable account drafts, separate from immutable issued lineups.
-- A completed draft retains an identity-only receipt for retry; no score rows change.
create table public.account_custom_lineup_drafts (
  draft_id uuid primary key check (draft_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  account_id uuid not null references auth.users(id) on delete cascade,
  revision integer not null check (revision between 1 and 1000000000),
  payload jsonb,
  issued_puzzle_id text unique references public.custom_nine_issued_challenges(puzzle_id),
  discarded_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint account_custom_lineup_draft_state check (
    (issued_puzzle_id is null and discarded_at is null and payload is not null
      and jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 12000)
    or (issued_puzzle_id is not null and discarded_at is null and issued_puzzle_id = 'custom-lineup-v2-' || draft_id::text and payload is null)
    or (issued_puzzle_id is null and discarded_at is not null and payload is null)
  )
);
create index account_custom_lineup_drafts_active_idx
  on public.account_custom_lineup_drafts(account_id, updated_at desc, draft_id)
  where issued_puzzle_id is null and discarded_at is null;
alter table public.account_custom_lineup_drafts enable row level security;
revoke all on public.account_custom_lineup_drafts from public, anon, authenticated, service_role;
grant select, insert, update on public.account_custom_lineup_drafts to service_role;

-- Stable creation key and optimistic revision. One exact lost-ack retry is safe.
-- A new draft consumes one of 100 active slots; per-owner advisory lock serializes
-- concurrent creations, but ordinary saves need only the exact draft row lock.
create function public.save_account_custom_lineup_draft(
  p_account_id uuid, p_draft_id uuid, p_expected_revision integer, p_payload jsonb
) returns jsonb language plpgsql security invoker set search_path = ''
as $save$
declare d public.account_custom_lineup_drafts%rowtype;
begin
  if p_account_id is null or p_draft_id is null or p_expected_revision is null
    or p_expected_revision < 0 or p_expected_revision >= 1000000000
    or p_payload is null or jsonb_typeof(p_payload) <> 'object'
    or octet_length(p_payload::text) > 12000 then
    raise exception 'Invalid draft.' using errcode='22023';
  end if;
  if p_expected_revision = 0 then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ib:custom-draft:' || p_account_id::text, 0));
  end if;
  select * into d from public.account_custom_lineup_drafts
    where draft_id=p_draft_id and account_id=p_account_id for update;
  if not found then
    if p_expected_revision <> 0 then return jsonb_build_object('kind','not_found'); end if;
    if (select count(*) from public.account_custom_lineup_drafts
        where account_id=p_account_id and issued_puzzle_id is null and discarded_at is null) >= 100 then
      return jsonb_build_object('kind','limit');
    end if;
    insert into public.account_custom_lineup_drafts(draft_id,account_id,revision,payload)
      values(p_draft_id,p_account_id,1,p_payload) on conflict(draft_id) do nothing
      returning * into d;
    if not found then return jsonb_build_object('kind','not_found'); end if;
  elsif d.discarded_at is not null then
    return jsonb_build_object('kind','not_found');
  elsif d.issued_puzzle_id is not null then
    return jsonb_build_object('kind','issued','puzzleId',d.issued_puzzle_id,'revision',d.revision);
  elsif d.revision = p_expected_revision then
    if d.payload is distinct from p_payload then
      update public.account_custom_lineup_drafts
        set payload=p_payload,revision=revision+1,updated_at=now()
        where draft_id=p_draft_id and account_id=p_account_id returning * into d;
    end if;
  elsif not (d.revision = p_expected_revision+1 and d.payload = p_payload) then
    return jsonb_build_object('kind','conflict');
  end if;
  return jsonb_build_object('kind','saved','id',d.draft_id,'revision',d.revision,
    'updatedAt',d.updated_at,'payload',d.payload);
end;
$save$;
revoke all on function public.save_account_custom_lineup_draft(uuid,uuid,integer,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.save_account_custom_lineup_draft(uuid,uuid,integer,jsonb) to service_role;

-- Existing canonical issuer materializes the candidate. This transaction only
-- accepts the exact saved revision and canonical ordered player IDs, then freezes
-- the same immutable issued row and consumes the draft together. A committed
-- retry returns only the original receipt. Draft UUID is the issued UUID.
create function public.issue_account_custom_lineup_draft(
  p_account_id uuid,p_draft_id uuid,p_expected_revision integer,
  p_expected_payload jsonb,p_issued_row jsonb
) returns jsonb language plpgsql security invoker set search_path = ''
as $issue$
declare d public.account_custom_lineup_drafts%rowtype;
declare c public.custom_nine_issued_challenges%rowtype;
declare v_ids jsonb;
begin
  select * into d from public.account_custom_lineup_drafts
    where draft_id=p_draft_id and account_id=p_account_id for update;
  if not found or d.discarded_at is not null then return jsonb_build_object('kind','not_found'); end if;
  if d.issued_puzzle_id is not null then
    if d.revision is distinct from p_expected_revision then return jsonb_build_object('kind','conflict'); end if;
    return jsonb_build_object('kind','issued','puzzleId',d.issued_puzzle_id,'revision',d.revision);
  end if;
  if d.revision is distinct from p_expected_revision
     or d.payload is distinct from p_expected_payload then
    return jsonb_build_object('kind','conflict');
  end if;
  select jsonb_agg(s.value->'playerId' order by s.ordinality) into v_ids
    from jsonb_array_elements(d.payload->'slots') with ordinality as s(value,ordinality);
  select * into c from jsonb_populate_record(null::public.custom_nine_issued_challenges,p_issued_row);
  if c.puzzle_id is distinct from 'custom-lineup-v2-' || p_draft_id::text
    or c.schema_version is distinct from 2 or c.ruleset_version is distinct from 'points-v4'
    or c.creator_account_id is distinct from p_account_id
    or c.owner_capability_digest is not null
    or c.canonical_player_ids is distinct from v_ids
    or c.strike_limit is distinct from (d.payload->>'strikeLimit')::smallint
    or jsonb_array_length(v_ids) not between 3 and 9
    or c.display_title is null then
    raise exception 'Invalid draft issuance.' using errcode='23514';
  end if;
  insert into public.custom_nine_issued_challenges(
    puzzle_id,schema_version,ruleset_version,canonical_player_ids,clue_snapshot,
    issued_at,display_title,creator_account_id,strike_limit
  ) values(c.puzzle_id,c.schema_version,c.ruleset_version,c.canonical_player_ids,c.clue_snapshot,
    c.issued_at,c.display_title,p_account_id,c.strike_limit);
  update public.account_custom_lineup_drafts set payload=null,issued_puzzle_id=c.puzzle_id,updated_at=now()
    where draft_id=p_draft_id and account_id=p_account_id;
  return jsonb_build_object('kind','issued','puzzleId',c.puzzle_id,'revision',d.revision);
end;
$issue$;
revoke all on function public.issue_account_custom_lineup_draft(uuid,uuid,integer,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.issue_account_custom_lineup_draft(uuid,uuid,integer,jsonb,jsonb) to service_role;

-- User-initiated discard clears the editable payload and leaves a tombstone so
-- delayed autosaves cannot recreate it. Never delete an issued lineup or scores.
create function public.discard_account_custom_lineup_draft(
  p_account_id uuid,p_draft_id uuid,p_expected_revision integer
) returns jsonb language plpgsql security invoker set search_path=''
as $discard$
declare d public.account_custom_lineup_drafts%rowtype;
begin
  select * into d from public.account_custom_lineup_drafts
    where account_id=p_account_id and draft_id=p_draft_id for update;
  if not found then return jsonb_build_object('kind','not_found'); end if;
  if d.issued_puzzle_id is not null then return jsonb_build_object('kind','conflict'); end if;
  if d.discarded_at is not null then return jsonb_build_object('kind','discarded'); end if;
  if d.revision is distinct from p_expected_revision then return jsonb_build_object('kind','conflict'); end if;
  update public.account_custom_lineup_drafts set payload=null,discarded_at=now(),updated_at=now()
    where account_id=p_account_id and draft_id=p_draft_id;
  return jsonb_build_object('kind','discarded');
end;
$discard$;
revoke all on function public.discard_account_custom_lineup_draft(uuid,uuid,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.discard_account_custom_lineup_draft(uuid,uuid,integer) to service_role;
