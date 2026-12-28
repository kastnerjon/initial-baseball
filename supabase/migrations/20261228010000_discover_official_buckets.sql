-- Only the server selects these exact identities, after archive admission.
-- Retain v2 as the single source of eligible score buckets. No individual results.
create function public.discover_official_buckets_v1(p_keys jsonb)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  answer jsonb;
begin
  if jsonb_typeof(p_keys) is distinct from 'array' or octet_length(p_keys::text) > 8192 then
    raise exception 'Invalid Discover request' using errcode = '22023';
  end if;
  if jsonb_array_length(p_keys) > 31 or exists (
    select 1 from jsonb_array_elements(p_keys) as k(item)
    where jsonb_typeof(item) is distinct from 'object'
       or jsonb_typeof(item->'id') is distinct from 'string'
       or length(item->>'id') not between 1 and 128
       or jsonb_typeof(item->'day') is distinct from 'string'
       or item->>'day' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       or jsonb_typeof(item->'number') is distinct from 'number'
       or item->>'number' !~ '^[1-9][0-9]{0,8}$'
  ) then
    raise exception 'Invalid Discover identity' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', item->>'id', 'day', item->>'day', 'number', item->'number',
    'buckets', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'points', b.points, 'result_count', b.result_count
      ) order by b.points), '[]'::jsonb)
      from public.daily_nine_completed_score_buckets_v2(
        item->>'id', (item->>'day')::date, (item->>'number')::integer,
        'points-v4', null::text
      ) b
    )
  ) order by pos), '[]'::jsonb)
  into answer
  from jsonb_array_elements(p_keys) with ordinality as k(item, pos);
  return answer;
end;
$$;
revoke all on function public.discover_official_buckets_v1(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.discover_official_buckets_v1(jsonb) to service_role;
