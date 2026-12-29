begin;
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  adult boolean not null default false
);
create policy "profiles_select_own" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "profiles_update_own" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select, update(adult) on public.profiles to authenticated;
create function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function public.create_profile_for_new_user() from public, anon, authenticated;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.create_profile_for_new_user();

insert into public.profiles (id) select id from auth.users on conflict (id) do nothing;
create table public.experts (
  email text primary key check (email = lower(trim(email)) and length(email) between 3 and 254),
  user_id uuid unique references auth.users(id) on delete cascade,
  active boolean not null default true
);
alter table public.experts enable row level security;
revoke all on public.experts from public, anon, authenticated;
grant select, insert, update on public.experts to service_role;
commit;
