import { createClient } from "@supabase/supabase-js";

// Supabase project credentials come from environment variables — see
// `.env.example`. The anon key is safe to ship in the browser bundle:
// row level security (supabase/migrations/0001_init.sql) decides what a
// signed-in cook may read and write, not the key.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** True when the app has Supabase credentials and can talk to the backend. */
export const isConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = createClient(supabaseUrl ?? "", supabaseAnonKey ?? "");

/** Storage bucket that holds every photo (recipes, reviews, posts, avatars, covers). */
export const PHOTOS_BUCKET = "photos";

/**
 * The community profile that owns the seeded TheMealDB recipes.
 * Must match the id in supabase/seed.sql and the RLS exception in
 * supabase/migrations/0001_init.sql. It never equals a real auth.uid(),
 * so nobody can impersonate it.
 */
export const COMMUNITY_ID = "11111111-1111-4111-8111-111111111111";

/** Public URL for a photo stored at `path` inside the photos bucket. */
export function photoUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (!isConfigured) return null;
  return supabase.storage.from(PHOTOS_BUCKET).getPublicUrl(path).data.publicUrl;
}
