# Recipe Rally — open-web port

The real Recipe Rally app, rebuilt to run on the open web for **$0/month**:
**Vite + React** frontend on Vercel (Hobby plan) and **Supabase** (free tier)
for Postgres + Storage + Auth. The prototype it was ported from lived inside
Muse (React + Bun + SQLite + Muse blob storage) and could not be uploaded to
normal hosting as-is — this is the ported version James asked for on
2026-11-27: it saves recipes, accounts, meal plans, shopping lists, reviews
and community posts for real users.

> **Status: live at https://reciperally.com** (Vercel + Supabase free
> tiers). The Android app is in closed testing on Google Play, and the
> website has a gated Testers page — approved testers get the Play test
> build, a tester title and badge, and every tester tool as it is added
> (see `supabase/migrations/0004_testers.sql`).
>
> **Source of truth:** this repo. Deploys currently run from this folder
> through the deploy helper; once the repo is on GitHub, the Vercel
> project can be connected to it so a push to `main` redeploys the site
> automatically.

## What is in here

| Path | What it is |
| --- | --- |
| `src/App.tsx` | The whole UI — Discover, recipe detail, Planner, Shopping, Community, Profile, recipe form, print view — ported from the prototype with the Muse SDK calls removed and a sign-in screen added. The serving-scaler and nutrition fixes are intact. |
| `src/api.ts` | Every server action from the prototype, re-implemented as Supabase calls with the same names and response shapes (19 methods). |
| `src/supabase.ts` | Supabase client setup + photo-URL helper + the community profile id. |
| `src/lib/nutrition.ts` | Nutrition estimation (USDA-consistent per-100g table), ported verbatim. |
| `src/lib/sections.ts` | Store-section grouping + rough price estimates, ported verbatim. |
| `src/lib/photos.ts` | Photo picking, downscaling (max 1600px — protects the 1 GB free storage) and upload to Supabase Storage. |
| `src/theme.css` | Tailwind 4 theme (light/dark) from the prototype, with the Muse host bits removed. |
| `supabase/migrations/0001_init.sql` | All 8 tables (profiles, recipes, reviews, meal_plans, shopping_checks, shopping_custom, posts, nutrition_cache) + row level security + the public `photos` bucket. |
| `supabase/seed.sql` | The 21 TheMealDB community recipes + the community profile. |
| `supabase/seed-photos/` | The 21 recipe photos that go with the seed (upload with `npm run seed-photos`). |
| `scripts/upload-seed-photos.mjs` | Uploads the seed photos to Storage (needs the service-role key, terminal only). |

## How the port differs from the prototype

- **Real accounts.** The prototype had no login — everyone was hard-coded
  profile key `"me"`. Here cooks sign up with email + password (Supabase
  Auth); `profiles.id` is the Auth user id. Anyone can browse recipes
  without signing in; adding, planning, reviewing and posting need an account.
- **Private planner + shopping list.** In the prototype, meal plans and
  shopping checks had no owner at all. Here they carry `user_id` and row
  level security keeps each cook's planner and list private.
- **Photos in Supabase Storage.** Blob keys became storage paths in one
  public bucket (`photos`). Uploads are downscaled to 1600px max so the
  1 GB free storage lasts.
- **No server of our own.** The prototype's Bun server actions are now
  client-side Supabase calls. The pure logic (nutrition, shopping-list
  building) moved into `src/lib/` and runs in the browser.
- **The ad placeholder and Pro preview are unchanged** — still UI-only.
  There is no payment code; Pro payments are a later phase (Stripe, via
  the LLC's bank account).

## Deploy it (about 30–45 minutes, $0)

### 1. Supabase (free tier) — the database, logins and photos

1. Create an account at https://supabase.com and make a **new project**
   (any name, e.g. `recipe-rally`; pick any region; set a database password
   and keep it somewhere safe).
2. Open the **SQL Editor** and run `supabase/migrations/0001_init.sql`
   (copy-paste the whole file), then run `supabase/seed.sql`.
3. Upload the seed photos:
   ```bash
   npm install
   SUPABASE_URL=https://your-project-ref.supabase.co \
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-key \
   npm run seed-photos
   ```
   Get the service-role key from Project Settings → API. Never put it in
   the frontend or in git — it is only for this one terminal command.
   (Alternative: skip this step and use the in-app "Load community recipes"
   button after signing in — it downloads the same photos from TheMealDB
   itself. The seed photos here are the same files, saved so the seed
   doesn't depend on TheMealDB being up.)
4. Copy the **Project URL** and **anon public key** from Project Settings →
   API into a `.env` file (see `.env.example`).
5. Optional but recommended for a smooth first test: Authentication →
   Providers → Email → turn **Confirm email OFF**. With it on (the
   default), every new cook must click a confirmation link in their inbox
   before they can sign in. The app handles both cases, but off is less
   friction while testing.

### 2. Vercel (Hobby plan) — the website

1. Push this folder to a GitHub repo (private is fine).
2. Create an account at https://vercel.com, **Add New → Project**, import
   the repo. Framework preset: **Vite**. Build command `npm run build`,
   output directory `dist`.
3. In Project Settings → Environment Variables add `VITE_SUPABASE_URL`
   and `VITE_SUPABASE_ANON_KEY` (same values as `.env`), then redeploy.
4. Open the `*.vercel.app` URL and test: browse recipes, create an
   account, add a recipe, plan a meal, check the shopping list.

### 3. Point reciperally.com at it (Hostinger DNS)

The domain is registered at Hostinger (domain only, no hosting).

1. In Vercel: Project Settings → Domains → add `reciperally.com` and
   `www.reciperally.com`. Vercel shows the DNS records it wants.
2. In Hostinger (hPanel → Domains → reciperally.com → DNS): add the
   records Vercel asks for — typically an `A` record for `@` and a `CNAME`
   for `www` (Vercel shows the exact values). Remove any conflicting `A`
   records for `@`/`www` first.
3. Wait for DNS to propagate (usually minutes, can take up to a day).
   Vercel issues the HTTPS certificate automatically once DNS resolves.
4. **Don't share reciperally.com publicly until this is done and tested**
   — the domain currently points nowhere.

## Free-tier limits that will matter (checked Nov 2026 — re-check before launch)

**Supabase Free ($0):** 500 MB database per project, 1 GB file storage,
5 GB egress/month, 50,000 monthly active users, 2 active projects.
**The one that bites first: free projects pause after 7 days with no
activity** — the site goes down until someone wakes it in the dashboard.
Keep the project active (any visit counts) or budget for Pro ($25/mo)
before launch. No automatic backups on Free: export the database from
the dashboard now and then (Table Editor → Export, or `pg_dump`).
Rough headroom: 500 MB holds tens of thousands of recipes; 1 GB of
photos holds roughly 600–1,000 downscaled dish photos.

**Vercel Hobby ($0):** 100 GB bandwidth/month, 1M function invocations,
1 developer seat, 100 deployments/day. **Important: Hobby is for
personal, non-commercial use only.** Recipe Rally plans to take money
(Founding Member $30 lifetime Pro, Pro subscriptions, ads), so the moment
it earns anything it needs Vercel Pro ($20/seat/month) — or the site
moves to Netlify's free Starter plan, which allows commercial use
(100 GB bandwidth, 300 build minutes, 125K function invocations/month).
This is a launch decision, not a build blocker: Hobby is fine for
testing and feedback, Pro/Netlify is the step before taking payments.

**What happens at a limit:** both providers pause or error rather than
charging — Hobby has no overage billing, so the site would stop serving
until the next monthly cycle or an upgrade. Nothing here can surprise
James with a bill.

## Local development

```bash
npm install
cp .env.example .env   # fill in your Supabase URL + anon key
npm run dev            # http://localhost:5173
npm run build          # typecheck + production build
```

## What still needs a human decision

- **Supabase + Vercel accounts** — James creates them (free, email +
  password). Nobody else's account should hold his app's data.
- **Email confirmation on or off** — off is easier for testing (see step 1.5).
- **Vercel Hobby vs Netlify** — Hobby for testing; Netlify free (or
  Vercel Pro $20/mo) before the app takes any money, because Hobby
  forbids commercial use.
- **Payments are NOT in this build** — Founding Member / Pro checkout
  (Stripe, LLC bank account) is a separate step after the free site works.
- **The 21 seeded recipes are TheMealDB's** (free community database,
  storable per its terms) — the same source the prototype used.
