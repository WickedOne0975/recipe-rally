-- 0007_birthday_cards.sql
-- Shared birthday-card guestbook: anyone with the link can read the card and
-- sign it (name + message). No sign-in needed. Anonymous users can only
-- insert signatures, never update or delete them.

create table if not exists public.birthday_cards (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  recipient_name text not null,
  cover_image_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.birthday_signatures (
  id bigint generated always as identity primary key,
  card_id uuid not null references public.birthday_cards(id) on delete cascade,
  signer_name text not null check (char_length(signer_name) between 1 and 100),
  message text not null check (char_length(message) between 1 and 1000),
  created_at timestamptz not null default now()
);

alter table public.birthday_cards enable row level security;
alter table public.birthday_signatures enable row level security;

create policy "anyone reads birthday cards"
  on public.birthday_cards for select using (true);

create policy "anyone reads birthday signatures"
  on public.birthday_signatures for select using (true);

create policy "anyone signs a birthday card"
  on public.birthday_signatures for insert with check (true);

-- Seed Justin St. John's card.
insert into public.birthday_cards (slug, recipient_name)
values ('justin-st-john', 'Justin St. John')
on conflict (slug) do nothing;
