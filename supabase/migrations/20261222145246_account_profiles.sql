-- Private mutable player settings; no result association or public read.
create table public.account_profiles (
  account_id uuid primary key references auth.users(id) on delete cascade,
  display_alias text check (display_alias is null or (
    display_alias = btrim(display_alias) and char_length(display_alias) between 1 and 32
    and octet_length(display_alias) <= 96 and display_alias !~ '[[:cntrl:]]'
  )),
  show_anonymous boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.account_profiles enable row level security;
revoke all on public.account_profiles from public, anon, authenticated, service_role;
grant select, insert, update on public.account_profiles to service_role;
comment on table public.account_profiles is
  'Private account-owned alias and anonymous preference. No browser grants, email, discoverability or result ownership. Verified-session adapter only.';
