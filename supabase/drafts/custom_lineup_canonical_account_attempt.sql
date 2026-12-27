-- DRAFT ONLY: select one canonical account-owned Custom attempt in the
-- existing ledger. No new result store, historical rewrite, or activation.
alter table public.custom_nine_attempt_states
  add column canonical_account_attempt boolean not null default false;
create unique index custom_lineup_canonical_account_attempt
  on public.custom_nine_attempt_states(challenge_id,result_account_id)
  where canonical_account_attempt and result_account_id is not null;

-- Runs AFTER existing provenance guard (alphabetical BEFORE trigger order).
-- Serialize creation, first binding and canonical selection for one scope.
-- Ordinary already-bound CAS transitions do not acquire a scope lock.
-- An old/default-off application must not create a competing bound attempt
-- or tombstone a selected one by advancing without verified provenance.
create function public.guard_custom_lineup_canonical_account_attempt()
returns trigger language plpgsql security invoker set search_path='' as $guard$
declare v_scope_changed boolean;
begin
  if tg_op='UPDATE' then
    if old.canonical_account_attempt and (not new.canonical_account_attempt
      or (old.result_account_id is not null and new.result_account_id is null
        and new.revision is distinct from old.revision))
    then raise exception 'Canonical Custom account provenance required' using errcode='23514'; end if;
    v_scope_changed:=new.result_account_id is distinct from old.result_account_id
      or (new.canonical_account_attempt and not old.canonical_account_attempt);
  else
    v_scope_changed:=true;
  end if;
  if new.canonical_account_attempt and (not new.result_account_bound or new.creator_seen
    or (new.result_account_id is null and (tg_op='INSERT' or not old.canonical_account_attempt)))
  then raise exception 'Invalid canonical Custom attempt' using errcode='23514'; end if;
  if not v_scope_changed or new.result_account_id is null then return new; end if;
  if new.challenge_id not like 'custom-lineup-v2-%' then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'custom-account-attempt:'||new.result_account_id::text||':'||new.challenge_id,0));
  if exists(select 1 from public.custom_nine_attempt_states a
    where a.challenge_id=new.challenge_id and a.result_account_id=new.result_account_id
      and a.attempt_id<>new.attempt_id and (a.canonical_account_attempt or new.canonical_account_attempt))
  then raise exception 'Conflicting canonical Custom account attempt' using errcode='23514'; end if;
  return new;
end
$guard$;
revoke all on function public.guard_custom_lineup_canonical_account_attempt() from public,anon,authenticated,service_role;
grant execute on function public.guard_custom_lineup_canonical_account_attempt() to service_role;
create trigger zz_custom_lineup_canonical_account_guard before insert or update
on public.custom_nine_attempt_states for each row execute function public.guard_custom_lineup_canonical_account_attempt();

-- Trusted server only. Scope derives from verified Auth, never request body.
-- If there is exactly one pre-existing account-owned row, select it in place.
-- If several exist, do not choose by score, recency or browser: preserve all.
-- Bootstrap may create an initial attempt only after obtaining the exact
-- immutable opening token. Subsequent requests use a read of the marker.
create function public.select_custom_lineup_account_attempt(
  p_account_id uuid,p_challenge_id text,p_initial_token text,p_new_digest text
) returns jsonb language plpgsql security invoker set search_path='' as $select$
declare v_row public.custom_nine_attempt_states%rowtype; v_count integer; v_creator uuid;
begin
  if p_account_id is null or p_challenge_id is null
    or p_challenge_id !~ '^custom-lineup-v2-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or p_initial_token is null or octet_length(p_initial_token) not between 1 and 4096
    or p_new_digest is null or p_new_digest !~ '^[0-9a-f]{64}$'
  then raise exception 'Invalid Custom account scope' using errcode='22023'; end if;
  select creator_account_id into v_creator from public.custom_nine_issued_challenges
    where puzzle_id=p_challenge_id and schema_version=2 and ruleset_version='points-v4';
  if not found then return jsonb_build_object('status','not_found'); end if;
  if v_creator is not distinct from p_account_id then return jsonb_build_object('status','creator'); end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'custom-account-attempt:'||p_account_id::text||':'||p_challenge_id,0));
  select count(*) into v_count from (select 1 from public.custom_nine_attempt_states
    where challenge_id=p_challenge_id and result_account_id=p_account_id limit 2) candidates;
  if v_count>1 then return jsonb_build_object('status','ambiguous'); end if;
  if v_count=1 then
    select * into v_row from public.custom_nine_attempt_states
      where challenge_id=p_challenge_id and result_account_id=p_account_id for update;
    if not found or not v_row.result_account_bound or v_row.creator_seen
      or v_row.result_account_verified_revision is distinct from v_row.revision
    then return jsonb_build_object('status','conflict'); end if;
    if not v_row.canonical_account_attempt then
      update public.custom_nine_attempt_states set canonical_account_attempt=true
        where attempt_id=v_row.attempt_id returning * into v_row;
      if not found then return jsonb_build_object('status','conflict'); end if;
    end if;
  else
    insert into public.custom_nine_attempt_states(
      challenge_id,browser_key_digest,attempt_id,revision,current_progression_token,terminal_at_bats,
      status,completed_at,result_account_bound,result_account_id,result_account_verified_revision,canonical_account_attempt)
    values(p_challenge_id,p_new_digest,gen_random_uuid(),0,p_initial_token,'[]','active',null,true,p_account_id,0,true)
    on conflict do nothing returning * into v_row;
    if not found then return jsonb_build_object('status','conflict'); end if;
  end if;
  return jsonb_build_object('status','ready','attempt_id',v_row.attempt_id,'browser_key_digest',v_row.browser_key_digest);
end
$select$;
revoke all on function public.select_custom_lineup_account_attempt(uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.select_custom_lineup_account_attempt(uuid,text,text,text) to service_role;
