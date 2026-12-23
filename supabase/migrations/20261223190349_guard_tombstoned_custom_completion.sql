-- Prevent a tombstoned verified attempt from becoming a new guest result.
-- Existing scores and exact retries are unaffected.
create function public.guard_new_custom_completion_account()
returns trigger language plpgsql security invoker set search_path=''
as $guard$
declare v_attempt public.custom_nine_attempt_states%rowtype;
begin
  if new.schema_version <> 2 then return new; end if;
  select * into v_attempt from public.custom_nine_attempt_states a
    where a.attempt_id=new.submission_id::uuid and a.challenge_id=new.challenge_id
    for update;
  if not found or (v_attempt.result_account_bound and
    (v_attempt.result_account_id is null or
     v_attempt.result_account_verified_revision is distinct from v_attempt.revision))
  then
    raise exception 'Custom completion account provenance is unavailable.' using errcode='23514';
  end if;
  return new;
end;
$guard$;
revoke all on function public.guard_new_custom_completion_account()
  from public,anon,authenticated,service_role;
grant execute on function public.guard_new_custom_completion_account() to service_role;
create trigger custom_new_completion_account_guard
before insert on public.custom_nine_completed_results
for each row execute function public.guard_new_custom_completion_account();
