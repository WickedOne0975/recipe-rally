-- Recipe Rally — tester access (0004).
-- Only profiles James marks as testers can see the tester page tools
-- (the Play closed-test opt-in link and any future tester-only pages,
-- tools or downloads). Cooks apply from the Testers page with their
-- name, registration email, Discord username and reason; James approves
-- them from the Profile view, or finds a cook by name and makes them a
-- tester directly. Testers pick a title that shows with their username
-- everywhere in the app.
-- Run this in the Supabase SQL editor (or `supabase db push`).
--
-- The owner email is hardcoded in the policies below because this is a
-- single-owner app: James Killion (jdkillion0975@gmail.com) is the only
-- person who approves testers.

-- ---------- tester_profiles ----------
create table public.tester_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  title text,
  granted_at timestamptz not null default now()
);

-- ---------- tester_requests ----------
create table public.tester_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  requester_name text not null default '',
  full_name text not null default '',
  email text not null default '',
  discord_username text not null default '',
  reason text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  created_at timestamptz not null default now()
);
create index tester_requests_status_idx on public.tester_requests (status, created_at desc);
-- One pending request per cook.
create unique index tester_requests_one_pending_idx on public.tester_requests (user_id) where status = 'pending';

-- ---------- row level security ----------
alter table public.tester_profiles enable row level security;
alter table public.tester_requests enable row level security;

-- Tester titles show with usernames everywhere in the app, so tester
-- rows are publicly readable. (User ids are already public via recipes.)
create policy "tester rows are publicly readable" on public.tester_profiles
  for select using (true);
-- Only the owner grants tester access.
create policy "owner grants tester access" on public.tester_profiles
  for insert with check (auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com');
-- Only the owner revokes tester access.
create policy "owner revokes tester access" on public.tester_profiles
  for delete using (auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com');
-- A tester picks their own title.
create policy "testers set their own title" on public.tester_profiles
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- A cook can see their own requests; the owner sees all of them.
create policy "cooks see their own tester requests" on public.tester_requests
  for select using (auth.uid() = user_id or auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com');
-- A cook asks for tester access for themselves.
create policy "cooks request tester access" on public.tester_requests
  for insert with check (auth.uid() = user_id);
-- Only the owner approves or declines requests.
create policy "owner decides tester requests" on public.tester_requests
  for update using (auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com')
  with check (auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com');
