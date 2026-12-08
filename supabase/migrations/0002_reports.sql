-- Recipe Rally — recipe reports (0002).
-- Testers flag a bad recipe or photo from the recipe page; reports land
-- here and the app owner reviews them in the Profile view.
-- Run this in the Supabase SQL editor (or `supabase db push`).
--
-- The owner email is hardcoded in the status-update policy below because
-- this is a single-owner app: James Killion (jdkillion0975@gmail.com) is
-- the only person who reviews reports.

-- ---------- recipe_reports ----------
create table public.recipe_reports (
  id bigint generated always as identity primary key,
  recipe_id bigint not null references public.recipes (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reporter_name text not null,
  reason text not null check (reason in ('Wrong photo', 'Wrong ingredients or instructions', 'Spam or advertising', 'Inappropriate content', 'Something else')),
  note text not null default '',
  status text not null default 'open' check (status in ('open', 'reviewed', 'resolved')),
  created_at timestamptz not null default now()
);
create index recipe_reports_recipe_idx on public.recipe_reports (recipe_id);
create index recipe_reports_status_idx on public.recipe_reports (status, created_at desc);

-- ---------- row level security ----------
alter table public.recipe_reports enable row level security;

-- Reports are publicly readable, same as reviews.
create policy "reports are publicly readable" on public.recipe_reports
  for select using (true);
create policy "users add their own reports" on public.recipe_reports
  for insert with check (auth.uid() = reporter_id);
create policy "reporters manage their own reports" on public.recipe_reports
  for all using (auth.uid() = reporter_id) with check (auth.uid() = reporter_id);
-- The owner may update a report's status (open -> reviewed -> resolved).
-- The owner email is hardcoded because this is a single-owner app.
create policy "owner may update report status" on public.recipe_reports
  for update using (auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com')
  with check (auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com');
