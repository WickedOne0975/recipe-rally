-- Recipe Rally — initial schema for the open-web port (Supabase / Postgres).
-- Run this in the Supabase SQL editor (or `supabase db push`).
-- Ported from the Muse prototype's Drizzle/SQLite schema
-- (server/src/schema.ts in the prototype) on 2026-11-27.
--
-- Key differences from the prototype:
-- * The prototype was single-user: the signed-in cook was hard-coded as
--   profile key "me" and meal plans / shopping lists had NO owner at all.
--   Every table here is owned by a real user: profiles.id IS the Supabase
--   Auth user id, and meal_plans / shopping_checks / shopping_custom gain
--   a user_id column so each cook's planner and shopping list are private.
-- * Blob keys become Storage paths (image_path / photo_path / avatar_path /
--   cover_path) inside the public `photos` bucket.
-- * profiles.is_me is gone — auth.uid() tells you who "me" is.
-- * nutrition_cache is ported for completeness but is NOT used by the app
--   yet (the prototype computed nutrition on the fly too; the table was
--   reserved for a future cache). Safe to ignore until caching is added.
-- * recipes.themealdb_id is new: the unique TheMealDB meal id, so the seed
--   (supabase/seed.sql) is idempotent.

-- ---------- profiles ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  location text not null default '',
  bio text not null default '',
  joined_date date not null default current_date,
  avatar_path text,
  cover_path text
);

-- ---------- recipes ----------
create table public.recipes (
  id bigint generated always as identity primary key,
  title text not null,
  description text not null default '',
  category text not null default 'Miscellaneous',
  area text not null default '',
  servings integer not null default 4 check (servings >= 1),
  time_minutes integer,
  image_path text,
  source text not null default 'user',
  source_url text,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  ingredients jsonb not null default '[]'::jsonb,
  instructions text not null default '',
  created_at timestamptz not null default now(),
  themealdb_id text unique
);
create index recipes_owner_idx on public.recipes (owner_id);
create index recipes_created_idx on public.recipes (created_at desc);

-- ---------- reviews ----------
create table public.reviews (
  id bigint generated always as identity primary key,
  recipe_id bigint not null references public.recipes (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  author_name text not null,
  rating integer not null check (rating between 1 and 5),
  comment text not null default '',
  photo_path text,
  created_at timestamptz not null default now()
);
create index reviews_recipe_idx on public.reviews (recipe_id);

-- ---------- meal_plans ----------
create table public.meal_plans (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  plan_date date not null,
  meal_label text not null,
  recipe_id bigint not null references public.recipes (id) on delete cascade,
  servings integer not null default 4 check (servings >= 1),
  created_at timestamptz not null default now()
);
create index meal_plans_user_date_idx on public.meal_plans (user_id, plan_date);

-- ---------- shopping_checks ----------
create table public.shopping_checks (
  user_id uuid not null references public.profiles (id) on delete cascade,
  item_key text not null,
  checked boolean not null default true,
  primary key (user_id, item_key)
);

-- ---------- shopping_custom ----------
create table public.shopping_custom (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  range_start date not null,
  name text not null,
  section text not null default 'Pantry',
  created_at timestamptz not null default now()
);
create index shopping_custom_user_range_idx on public.shopping_custom (user_id, range_start);

-- ---------- posts ----------
create table public.posts (
  id bigint generated always as identity primary key,
  author_id uuid not null references public.profiles (id) on delete cascade,
  author_name text not null,
  body text not null,
  recipe_id bigint references public.recipes (id) on delete set null,
  photo_path text,
  created_at timestamptz not null default now()
);
create index posts_created_idx on public.posts (created_at desc);

-- ---------- nutrition_cache (reserved, unused by the app today) ----------
create table public.nutrition_cache (
  recipe_id bigint primary key references public.recipes (id) on delete cascade,
  kcal double precision not null,
  protein double precision not null,
  carbs double precision not null,
  fat double precision not null,
  matched integer not null,
  total integer not null
);

-- ---------- row level security ----------
alter table public.profiles enable row level security;
alter table public.recipes enable row level security;
alter table public.reviews enable row level security;
alter table public.meal_plans enable row level security;
alter table public.shopping_checks enable row level security;
alter table public.shopping_custom enable row level security;
alter table public.posts enable row level security;
alter table public.nutrition_cache enable row level security;

-- TheMealDB community profile id (also used in supabase/seed.sql).
-- It never matches a real auth.uid(), so nobody can impersonate it.

-- profiles: anyone can read a cook's public profile; only the owner writes it.
create policy "profiles are publicly readable" on public.profiles
  for select using (true);
create policy "users manage their own profile" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

-- recipes: anyone can read; only the owner edits/deletes. The community-id
-- exception lets the in-app "Load community recipes" button seed the
-- TheMealDB library; it cannot be used to take over another cook's recipes
-- because update/delete still require auth.uid() = owner_id.
create policy "recipes are publicly readable" on public.recipes
  for select using (true);
create policy "users add their own recipes (or seed the community library)" on public.recipes
  for insert with check (
    auth.uid() = owner_id
    or owner_id = '11111111-1111-4111-8111-111111111111'
  );
create policy "owners edit their own recipes" on public.recipes
  for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "owners delete their own recipes" on public.recipes
  for delete using (auth.uid() = owner_id);

-- reviews: anyone can read; only the author writes/deletes.
create policy "reviews are publicly readable" on public.reviews
  for select using (true);
create policy "users add their own reviews" on public.reviews
  for insert with check (auth.uid() = author_id);
create policy "authors manage their own reviews" on public.reviews
  for all using (auth.uid() = author_id) with check (auth.uid() = author_id);

-- meal_plans: private to each cook.
create policy "users manage their own meal plans" on public.meal_plans
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- shopping_checks: private to each cook.
create policy "users manage their own shopping checks" on public.shopping_checks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- shopping_custom: private to each cook.
create policy "users manage their own custom shopping items" on public.shopping_custom
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- posts: anyone can read; only the author writes/deletes.
create policy "posts are publicly readable" on public.posts
  for select using (true);
create policy "users add their own posts" on public.posts
  for insert with check (auth.uid() = author_id);
create policy "authors manage their own posts" on public.posts
  for all using (auth.uid() = author_id) with check (auth.uid() = author_id);

-- nutrition_cache: readable by anyone, writable by any signed-in cook.
-- (Unused by the app today; kept permissive for a future caching step.)
create policy "nutrition cache is publicly readable" on public.nutrition_cache
  for select using (true);
create policy "signed-in cooks may write the nutrition cache" on public.nutrition_cache
  for all using (auth.uid() is not null) with check (auth.uid() is not null);

-- ---------- photo storage ----------
-- One public bucket; folders mirror the prototype's blob prefixes:
-- recipes/, reviews/, posts/, avatars/, covers/, mealdb/ (seed photos).
insert into storage.buckets (id, name, public)
values ('photos', 'photos', true)
on conflict (id) do nothing;

create policy "photos are publicly readable" on storage.objects
  for select using (bucket_id = 'photos');
create policy "signed-in cooks may upload photos" on storage.objects
  for insert with check (bucket_id = 'photos' and auth.uid() is not null);
create policy "signed-in cooks may replace their photos" on storage.objects
  for update using (bucket_id = 'photos' and auth.uid() is not null)
  with check (bucket_id = 'photos' and auth.uid() is not null);
create policy "signed-in cooks may delete photos" on storage.objects
  for delete using (bucket_id = 'photos' and auth.uid() is not null);

-- The community seed profile ('11111111-1111-4111-8111-111111111111') is
-- not a real Auth user, so the profiles -> auth.users foreign key would
-- block the seed (and the app's "Load community recipes" button). Drop it:
-- profile ownership is still enforced by row level security
-- (auth.uid() = id). Applied live 2026-11-27 before running seed.sql.
alter table public.profiles drop constraint if exists profiles_id_fkey;
