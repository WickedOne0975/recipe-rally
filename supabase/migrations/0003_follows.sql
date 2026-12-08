-- Recipe Rally — follows (migration 0003).
-- One-way follow, TikTok-style: a cook follows another cook to see their
-- posts on the home wall. Follower/following counts come from this table.
-- Run in the Supabase SQL editor (Dashboard -> SQL Editor -> New query).
-- profiles.id IS the Supabase Auth user id (see 0001_init.sql).

create table public.follows (
  id bigint generated always as identity primary key,
  follower_id uuid not null references public.profiles (id) on delete cascade,
  following_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (follower_id, following_id),
  check (follower_id <> following_id)
);
create index follows_follower_idx on public.follows (follower_id);
create index follows_following_idx on public.follows (following_id);

alter table public.follows enable row level security;

-- Anyone can read the follow graph (needed for public follower counts).
create policy "anyone can read follows"
  on public.follows for select using (true);

-- A signed-in cook can follow someone (only as themselves).
create policy "users can follow"
  on public.follows for insert
  with check (auth.uid() = follower_id);

-- A signed-in cook can unfollow (only their own follows).
create policy "users can unfollow"
  on public.follows for delete
  using (auth.uid() = follower_id);
