-- Recipe Rally — translations cache + profile language (migration 0012).
-- Phase F of the SocialChef-look redesign (Dec 19, 2026, tester
-- suggestion): cooks pick a language for the app chrome, and a
-- Translate button on recipes / blog posts machine-translates the
-- content server-side (api/translate.js, Google Cloud Translation).
-- Each item is translated once per language and cached here, so the
-- free 500k characters/month goes a long way.
-- The app degrades gracefully until this runs: the language picker
-- still works on-device, and content translation works uncached
-- (once the GOOGLE_TRANSLATE_API_KEY env var is set in Vercel).

-- ---------- translations cache ----------
create table if not exists public.translations (
  id bigint generated always as identity primary key,
  entity_type text not null check (entity_type in ('recipe', 'blog')),
  entity_id bigint not null,
  lang text not null check (lang in ('es','pt','fr','de','it','ar','hi','zh','ja','ko','ru','tl')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  unique (entity_type, entity_id, lang)
);
create index if not exists translations_entity_idx
  on public.translations (entity_type, entity_id, lang);

alter table public.translations enable row level security;

-- Cached translations of published content are public reading.
drop policy if exists "translations are publicly readable" on public.translations;
create policy "translations are publicly readable" on public.translations
  for select using (true);

-- Only the server endpoint writes cache rows. It uses the anon key
-- unless SUPABASE_SERVICE_ROLE_KEY is set in Vercel, so inserts are
-- allowed but updates/deletes are not: a cached translation can never
-- be overwritten through the public API, and the endpoint only ever
-- inserts text it fetched from a published recipe/blog post itself.
drop policy if exists "server caches translations" on public.translations;
create policy "server caches translations" on public.translations
  for insert with check (true);

-- ---------- profile language ----------
alter table public.profiles
  add column if not exists language text not null default 'en'
  check (language in ('en','es','pt','fr','de','it','ar','hi','zh','ja','ko','ru','tl'));
