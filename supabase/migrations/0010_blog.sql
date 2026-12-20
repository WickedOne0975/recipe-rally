-- Recipe Rally — blog (migration 0010). RUN THIS, James.
-- Phase D of the SocialChef-look redesign (Dec 19, 2026): members write
-- blog posts (kitchen stories, tips, family recipes), anyone can read
-- published posts, signed-in cooks comment, and a report button flags
-- bad posts for the owner — same pattern as recipe reports (0002).
-- The app degrades gracefully until this runs: /blog shows an empty
-- state and writing is paused with a friendly message.
--
-- The owner email is hardcoded in the moderation policies because this
-- is a single-owner app: James Killion (jdkillion0975@gmail.com) is the
-- only person who moderates the blog.

-- ---------- blog_posts ----------
create table public.blog_posts (
  id bigint generated always as identity primary key,
  author_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  excerpt text not null default '' check (char_length(excerpt) <= 300),
  body text not null default '' check (char_length(body) <= 30000),
  cover_path text,
  category text not null default 'Kitchen stories'
    check (category in (
      'Kitchen stories',
      'Tips & tricks',
      'Family recipes',
      'Seasonal',
      'Behind the Rally',
      'Community'
    )),
  status text not null default 'draft' check (status in ('draft', 'published')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index blog_posts_author_idx on public.blog_posts (author_id);
create index blog_posts_published_idx on public.blog_posts (status, created_at desc);
create index blog_posts_category_idx on public.blog_posts (category, created_at desc);

-- Keep updated_at honest on every edit.
create or replace function public.touch_blog_post()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger blog_posts_touch
  before update on public.blog_posts
  for each row execute function public.touch_blog_post();

-- ---------- blog_comments ----------
create table public.blog_comments (
  id bigint generated always as identity primary key,
  post_id bigint not null references public.blog_posts (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index blog_comments_post_idx on public.blog_comments (post_id, created_at asc);

-- ---------- blog_reports ----------
create table public.blog_reports (
  id bigint generated always as identity primary key,
  post_id bigint not null references public.blog_posts (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (reason in ('Spam or advertising', 'Inappropriate content', 'Wrong or misleading', 'Something else')),
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'open' check (status in ('open', 'reviewed', 'resolved')),
  created_at timestamptz not null default now()
);
create index blog_reports_post_idx on public.blog_reports (post_id);
create index blog_reports_status_idx on public.blog_reports (status, created_at desc);

-- ---------- row level security ----------
alter table public.blog_posts enable row level security;
alter table public.blog_comments enable row level security;
alter table public.blog_reports enable row level security;

-- blog_posts: published posts are public; drafts are the author's alone.
-- The owner can read, edit and delete any post (moderation).
create policy "published blog posts are readable" on public.blog_posts
  for select using (
    status = 'published'
    or auth.uid() = author_id
    or auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com'
  );
create policy "cooks write their own blog posts" on public.blog_posts
  for insert with check (auth.uid() = author_id);
create policy "authors and owner edit blog posts" on public.blog_posts
  for update using (
    auth.uid() = author_id
    or auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com'
  ) with check (
    auth.uid() = author_id
    or auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com'
  );
create policy "authors and owner delete blog posts" on public.blog_posts
  for delete using (
    auth.uid() = author_id
    or auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com'
  );

-- blog_comments: readable wherever the post is readable; signed-in
-- cooks comment as themselves on published posts (or their own drafts);
-- authors edit/delete their own, the owner deletes any.
create policy "blog comments follow post visibility" on public.blog_comments
  for select using (
    exists (
      select 1 from public.blog_posts p
      where p.id = blog_comments.post_id
        and (p.status = 'published' or p.author_id = auth.uid())
    )
    or auth.uid() = author_id
    or auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com'
  );
create policy "cooks comment as themselves" on public.blog_comments
  for insert with check (
    auth.uid() = author_id
    and exists (
      select 1 from public.blog_posts p
      where p.id = blog_comments.post_id
        and (p.status = 'published' or p.author_id = auth.uid())
    )
  );
create policy "authors edit their own blog comments" on public.blog_comments
  for update using (auth.uid() = author_id)
  with check (auth.uid() = author_id);
create policy "authors and owner delete blog comments" on public.blog_comments
  for delete using (
    auth.uid() = author_id
    or auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com'
  );

-- blog_reports: a cook flags a post; only the reporter and the owner
-- can see the report (unlike recipe reports, these stay private).
create policy "reporters and owner read blog reports" on public.blog_reports
  for select using (
    auth.uid() = reporter_id
    or auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com'
  );
create policy "cooks report blog posts" on public.blog_reports
  for insert with check (auth.uid() = reporter_id);
create policy "owner updates blog report status" on public.blog_reports
  for update using (auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com')
  with check (auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com');
create policy "reporters and owner delete blog reports" on public.blog_reports
  for delete using (
    auth.uid() = reporter_id
    or auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com'
  );
