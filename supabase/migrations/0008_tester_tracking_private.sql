-- Recipe Rally — tester tracking privacy fix (0008). RUN THIS, James.
-- Found Dec 19, 2026: tester_profiles is publicly readable (titles show
-- everywhere), and migration 0005 put the tracking email + checklist
-- columns on that same table — so tester emails were readable by anyone,
-- signed in or not. This moves tracking into an owner-only table and
-- drops the exposed columns. The app already reads/writes the new table
-- (with a fallback until this runs), so run it any time; nothing breaks.

create table if not exists public.tester_tracking (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  email text,
  google_added_at timestamptz,
  optin_email_sent_at timestamptz,
  opted_in_at timestamptz
);

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'tester_profiles'
               and column_name = 'email') then
    insert into public.tester_tracking (user_id, email, google_added_at, optin_email_sent_at, opted_in_at)
    select user_id, email, google_added_at, optin_email_sent_at, opted_in_at
    from public.tester_profiles
    on conflict (user_id) do update set
      email = excluded.email,
      google_added_at = excluded.google_added_at,
      optin_email_sent_at = excluded.optin_email_sent_at,
      opted_in_at = excluded.opted_in_at;
  end if;
end $$;

alter table public.tester_tracking enable row level security;

drop policy if exists "owner reads tester tracking" on public.tester_tracking;
create policy "owner reads tester tracking" on public.tester_tracking
  for select using (auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com');
drop policy if exists "owner writes tester tracking" on public.tester_tracking;
create policy "owner writes tester tracking" on public.tester_tracking
  for all using (auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com')
  with check (auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com');

-- Remove the publicly readable copies.
alter table public.tester_profiles
  drop column if exists email,
  drop column if exists google_added_at,
  drop column if exists optin_email_sent_at,
  drop column if exists opted_in_at;
