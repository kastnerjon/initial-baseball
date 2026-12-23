-- Isolated QA only: synthetic auth/profile rows roll back.
begin;
do $test$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  missing uuid := gen_random_uuid();
begin
  if not (select relrowsecurity from pg_class where oid='public.account_profiles'::regclass)
    or has_table_privilege('anon','public.account_profiles','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','public.account_profiles','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('service_role','public.account_profiles','DELETE')
    or not has_table_privilege('service_role','public.account_profiles','SELECT')
    or not has_table_privilege('service_role','public.account_profiles','INSERT')
    or not has_table_privilege('service_role','public.account_profiles','UPDATE')
    or exists(select 1 from pg_class c, lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) acl
      where c.oid='public.account_profiles'::regclass and acl.grantee=0)
  then raise exception 'profile privilege boundary'; end if;
  insert into auth.users(id) values (a),(b);
  insert into public.account_profiles(account_id) values (a);
  insert into public.account_profiles(account_id,display_alias,show_anonymous) values (b,'Captain',true);
  insert into public.account_profiles(account_id,display_alias,show_anonymous) values (a,'Captain',false)
    on conflict(account_id) do update set display_alias=excluded.display_alias,show_anonymous=excluded.show_anonymous;
  if not exists(select 1 from public.account_profiles where account_id=a and display_alias='Captain' and not show_anonymous)
    or not exists(select 1 from public.account_profiles where account_id=b and display_alias='Captain' and show_anonymous)
  then raise exception 'independent profile preferences'; end if;
  update public.account_profiles set display_alias=null,show_anonymous=true where account_id=a;
  if not exists(select 1 from public.account_profiles where account_id=a and display_alias is null and show_anonymous)
  then raise exception 'nullable alias'; end if;
  begin
    insert into public.account_profiles(account_id) values (missing);
    raise exception 'missing auth FK accepted';
  exception when foreign_key_violation then null; end;
  begin
    update public.account_profiles set display_alias=repeat('x',33) where account_id=a;
    raise exception 'overlong alias accepted';
  exception when check_violation then null; end;
  begin
    update public.account_profiles set display_alias=' ' where account_id=a;
    raise exception 'blank alias accepted';
  exception when check_violation then null; end;
  begin
    update public.account_profiles set display_alias='a'||chr(1)||'b' where account_id=a;
    raise exception 'control character accepted';
  exception when check_violation then null; end;
  delete from auth.users where id=a;
  if exists(select 1 from public.account_profiles where account_id=a)
    or not exists(select 1 from public.account_profiles where account_id=b)
  then raise exception 'account deletion FK isolation'; end if;
end;
$test$;
rollback;
