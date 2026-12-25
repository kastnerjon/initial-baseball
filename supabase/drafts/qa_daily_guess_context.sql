-- Isolated QA benchmark only. Remove the function after the paired comparison.
create function public.read_qa_daily_guess_context(p_date date, p_puzzle_id text, p_account_id uuid, p_purpose text)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
begin
  if p_date is null or not isfinite(p_date)
    or p_puzzle_id is null 
    or p_puzzle_id !~ '^daily-[0-9]{4}-[0-9]{2}-[0-9]{2}-editorial-[a-f0-9]{8}$'
    or substring(p_puzzle_id from 7 for 10) <> to_char(p_date, 'YYYY-MM-DD')
    or p_account_id is null or p_purpose is null or p_purpose not in ('ranked','practice') then
    raise exception 'invalid Daily guess scope' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'publication', public.read_authoritative_original_primary(p_date),
    'checkpoint', (select to_jsonb(c) - 'updated_at'
      from public.primary_daily_account_checkpoints c
      where c.account_id=p_account_id and c.puzzle_id=p_puzzle_id and c.puzzle_date=p_date
        and c.ruleset_version='points-v4' and c.purpose=p_purpose)
  );
end
$$;
revoke all on function public.read_qa_daily_guess_context(date,text,uuid,text) from public,anon,authenticated;
grant execute on function public.read_qa_daily_guess_context(date,text,uuid,text) to service_role;
