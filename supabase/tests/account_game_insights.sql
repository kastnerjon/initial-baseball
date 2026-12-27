-- Read-only regression over isolated verified histories. No fixture secrets.
begin;
set local role service_role;
do $test$
declare
  subject uuid;
  data jsonb;
  gated jsonb;
  f regprocedure := 'public.read_account_game_insights_v1(uuid,timestamptz,text,text,boolean,boolean)';
begin
  if has_function_privilege('anon',f,'execute') or has_function_privilege('authenticated',f,'execute')
    or not has_function_privilege('service_role',f,'execute') then raise exception 'unexpected access'; end if;
  for subject in
    select account_id from public.custom_result_account_links
    union select account_id from public.primary_daily_signed_completions where account_bound
    union select gen_random_uuid()
  loop
    data := public.read_account_game_insights_v1(subject,null,null,null,true,true);
    gated := public.read_account_game_insights_v1(subject,null,null,null,false,false);
    if gated->>'avgPercentile' is not null or gated->>'comparedGames'<>'0'
      or exists(select from jsonb_array_elements(gated->'rows') r where r->>'rank' is not null)
      then raise exception 'disabled comparison leaked'; end if;
    if coalesce((select jsonb_agg(r-'rank' order by n)
        from jsonb_array_elements(data->'rows') with ordinality t(r,n)),'[]'::jsonb)
      <> coalesce((select jsonb_agg(to_jsonb(p) order by recorded_at desc,result_source desc,result_id desc)
        from public.read_account_game_results_v1(subject) p),'[]'::jsonb)
      then raise exception 'changed account history'; end if;
    if exists(select from jsonb_array_elements(data->'rows') r where r->>'rank' is not null
      and (not (r->>'population_admitted')::boolean or (r#>>'{rank,total}')::int<2
        or (r#>>'{rank,place}')::int not between 1 and (r#>>'{rank,total}')::int))
      then raise exception 'invalid placement'; end if;
    if (select sum((v->>'ab')::int) from jsonb_array_elements(data->'groups') v)
        = (data#>>'{rows,0,history_at_bats}')::int
      and (select sum((v->>'points')::numeric) from jsonb_array_elements(data->'groups') v)
        <> (data#>>'{rows,0,history_points}')::numeric then raise exception 'era scoring drift'; end if;
  end loop;
end;
$test$;
rollback;
