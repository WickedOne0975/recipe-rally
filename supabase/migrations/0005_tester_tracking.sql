-- Recipe Rally — tester tracking (0005).
-- Per-tester checklist James asked for (2026-12-09): the email to reach
-- each tester, whether they are on the Google Play closed-test list,
-- whether the opt-in email went out, and whether they opted in.
-- The owner sets these from the Profile view; finished steps show as
-- done-states there so they drop off his to-do list.
-- Run this in the Supabase SQL editor (or `supabase db push`).

alter table public.tester_profiles
  add column if not exists email text,
  add column if not exists google_added_at timestamptz,
  add column if not exists optin_email_sent_at timestamptz,
  add column if not exists opted_in_at timestamptz;

-- Only the owner updates tester tracking. (Testers still set their own
-- title under the existing "testers set their own title" policy. RLS
-- policies are OR-ed, so a tester can technically update columns on
-- their own row too — same trust level as the title policy already
-- allowed, and the app only ever exposes title editing to testers.)
create policy "owner updates tester tracking" on public.tester_profiles
  for update using (auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com')
  with check (auth.jwt() ->> 'email' = 'jdkillion0975@gmail.com');

-- Backfill the five testers added 2026-12-09. All five are already on
-- the Play closed-test list and all five were emailed the opt-in link
-- from James's Gmail the same day, so both steps are marked done.
-- Nobody has opted in yet, so opted_in_at stays null.
-- (Run after the alter above.)
-- update public.tester_profiles tp
--   set email = u.email,
--       google_added_at = now(),
--       optin_email_sent_at = now()
--   from auth.users u
--   where tp.user_id = u.id
--     and lower(u.email) in (
--       'brandy.juneau@gmail.com',
--       'suzzannemartinez4@gmail.com',
--       'dtenderholt21@gmail.com',
--       'budss24ultra@gmail.com',
--       'hugillsumer@gmail.com'
--     );
