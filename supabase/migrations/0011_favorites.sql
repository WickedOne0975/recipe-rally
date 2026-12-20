-- Recipe Rally — account favorites + recipe form fields (migration 0011).
-- Phase E of the SocialChef-look redesign (Dec 19, 2026): Save becomes an
-- account favorite (device-local fallback stays for signed-out cooks),
-- and the upload form gains prep/cook times, difficulty, diet tags,
-- draft/publish and per-step photos. The app degrades gracefully until
-- this runs: favorites stay on the device and the extra form fields are
-- simply not stored yet.

-- ---------- favorites ----------
create table if not exists public.favorites (
  user_id uuid not null references public.profiles (id) on delete cascade,
  recipe_id bigint not null references public.recipes (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, recipe_id)
);
create index if not exists favorites_recipe_idx on public.favorites (recipe_id);
create index if not exists favorites_user_idx on public.favorites (user_id, created_at desc);

alter table public.favorites enable row level security;

drop policy if exists "cooks read their own favorites" on public.favorites;
create policy "cooks read their own favorites" on public.favorites
  for select using (auth.uid() = user_id);
drop policy if exists "cooks add their own favorites" on public.favorites;
create policy "cooks add their own favorites" on public.favorites
  for insert with check (auth.uid() = user_id);
drop policy if exists "cooks remove their own favorites" on public.favorites;
create policy "cooks remove their own favorites" on public.favorites
  for delete using (auth.uid() = user_id);

-- ---------- recipe form fields ----------
alter table public.recipes
  add column if not exists prep_minutes integer check (prep_minutes is null or prep_minutes between 0 and 1440),
  add column if not exists cook_minutes integer check (cook_minutes is null or cook_minutes between 0 and 1440),
  add column if not exists difficulty text check (difficulty is null or difficulty in ('Easy', 'Medium', 'Hard')),
  add column if not exists diet_tags text[] not null default '{}',
  add column if not exists status text not null default 'published' check (status in ('draft', 'published')),
  add column if not exists step_photo_paths jsonb not null default '[]'::jsonb;

create index if not exists recipes_status_idx on public.recipes (status, created_at desc);

-- Drafts are the author's alone; published recipes stay public.
drop policy if exists "recipes are publicly readable" on public.recipes;
drop policy if exists "published recipes are readable" on public.recipes;
create policy "published recipes are readable" on public.recipes
  for select using (status = 'published' or auth.uid() = owner_id);
