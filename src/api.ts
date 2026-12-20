// API layer for the open-web port of Recipe Rally.
//
// This replaces the prototype's server actions (server/src/actions.ts in
// the Muse app) one-for-one: same method names, same argument shapes, same
// response shapes, so the React UI barely changes. The differences:
// * Data lives in Supabase Postgres (via PostgREST) instead of SQLite.
// * Photos live in Supabase Storage instead of the Muse blob store; the
//   database stores a storage *path* and photoUrl() builds a public URL.
// * Auth is Supabase Auth (email + password). The prototype had no login
//   at all — the signed-in cook was hard-coded as profile key "me".
//   Here profiles.id IS the Auth user id, and every row carries its
//   owner's id, enforced by row level security as well as by the checks
//   below (defence in depth: the client check gives a friendly error,
//   RLS is the real guard).
// * Pure computation that used to run on the server (nutrition estimates,
//   shopping-list building, section/price rules) now runs in the browser
//   — see src/lib/nutrition.ts and src/lib/sections.ts.

import { z } from "zod";
import { COMMUNITY_ID, isConfigured, photoUrl, supabase } from "./supabase";
import { estimateNutrition, parseMeasure, type Ingredient, type NutritionEstimate } from "./lib/nutrition";
import { dietTagsForIngredients } from "./lib/diet";
import { priceFor, sectionFor } from "./lib/sections";
import { uploadPhoto, type Photo } from "./lib/photos";

const MEALDB = "https://www.themealdb.com/api/json/v1/1";

// ---------- shared types (same shapes the UI already consumes) ----------

export type RecipeCard = {
  id: number;
  title: string;
  category: string;
  area: string;
  servings: number;
  time_minutes: number | null;
  image_url: string | null;
  source: string;
  owner_key: string;
  author_name: string;
  author_avatar_url: string | null;
  author_title: string | null;
  // True for recipes owned by the community profile (the imported
  // Wikibooks/TheMealDB library). The UI shows those as "Added by Hempy,
  // Recipe Rally AI — under guidance of James Killion" with the original
  // source credited, instead of the community profile's display name.
  imported: boolean;
  avg_rating: number | null;
  review_count: number;
  mine: boolean;
  created_at: string;
  // Diet tags computed from the ingredient list (see src/lib/diet.ts):
  // keto = no obvious high-carb ingredient, gluten_free = no obvious
  // source of gluten. A starting filter, not a medical guarantee.
  keto: boolean;
  gluten_free: boolean;
  // Phase E form fields (migration 0011); null/empty until it runs.
  prep_minutes: number | null;
  cook_minutes: number | null;
  difficulty: string | null;
  diet_tags: string[];
  status: "draft" | "published";
};

export type RecipeDetail = {
  recipe: RecipeCard & {
    description: string;
    source_url: string | null;
    ingredients: Ingredient[];
    instructions: string;
    step_photo_urls: (string | null)[];
    nutrition: NutritionEstimate | null;
  };
  reviews: {
    id: number;
    author_name: string;
    author_title: string | null;
    mine: boolean;
    rating: number;
    comment: string;
    photo_url: string | null;
    created_at: string;
  }[];
};

export type Plan = {
  id: number;
  plan_date: string;
  meal_label: string;
  recipe_id: number;
  recipe_title: string;
  image_url: string | null;
  servings: number;
};

export type ShoppingData = {
  sections: {
    section: string;
    items: {
      name: string;
      detail: string;
      est_price: number;
      checked: boolean;
      custom_id: number | null;
    }[];
  }[];
  total_est: number;
  item_count: number;
};

export type Post = {
  id: number;
  author_name: string;
  author_title: string | null;
  author_key: string;
  mine: boolean;
  body: string;
  recipe_id: number | null;
  recipe_title: string | null;
  photo_url: string | null;
  created_at: string;
  // Group wall posts (migration 0006): null = community post.
  group_id: number | null;
  group_name: string | null;
};

export type Profile = {
  key: string;
  display_name: string;
  location: string;
  bio: string;
  joined_date: string;
  avatar_url: string | null;
  cover_url: string | null;
  recipe_count: number;
  review_count: number;
  planned_count: number;
  post_count: number;
};

// Reasons a tester can pick when reporting a recipe (also the values
// enforced by the recipe_reports.reason check in migration 0002).
export const REPORT_REASONS = [
  "Wrong photo",
  "Wrong ingredients or instructions",
  "Spam or advertising",
  "Inappropriate content",
  "Something else",
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export type Report = {
  id: number;
  recipe_id: number;
  recipe_title: string;
  reporter_name: string;
  reason: ReportReason;
  note: string;
  status: "open" | "reviewed" | "resolved";
  created_at: string;
};

// Tester access (migration 0004): only profiles James marks as testers
// can see the tester page tools. Cooks ask from the Testers page;
// James approves them from the Profile view.
export const TESTER_TITLES = ["Beta Tester", "Recipe Tester", "Founding Tester"] as const;
export type TesterTitle = (typeof TESTER_TITLES)[number];

export type TesterStatus = { isTester: boolean; hasPendingRequest: boolean; title: string | null };

export type TesterRequest = {
  id: number;
  user_id: string;
  requester_name: string;
  full_name: string;
  email: string;
  discord_username: string;
  reason: string;
  status: "pending" | "approved" | "declined";
  created_at: string;
};

export type Tester = {
  user_id: string;
  display_name: string;
  title: string | null;
  granted_at: string;
  // Tester checklist (migration 0005): the email to reach them, and
  // when each step was done. Null means not done yet.
  email: string | null;
  google_added_at: string | null;
  optin_email_sent_at: string | null;
  opted_in_at: string | null;
};

// ---------- groups & follows (migrations 0003 + 0006) ----------
// Migrations 0003 + 0006 ran Dec 19, 2026. Reads below still fail
// gracefully — empty lists, "not set up yet" — so the rest of the app
// (Discover, recipes, planner, shopping list, sign-in) keeps working
// until the tables exist. Writes throw a friendly message instead.

export type Group = {
  id: number;
  name: string;
  bio: string;
  avatar_url: string | null;
  cover_url: string | null;
  created_by: string;
  privacy: "private" | "public";
  invite_mode: "all" | "admins";
  edit_mode: "all" | "admins";
  created_at: string;
  member_count: number;
  my_role: "admin" | "member" | null;
};

export type GroupMember = {
  user_id: string;
  display_name: string;
  role: "admin" | "member";
  joined_at: string;
};

export type GroupShare = {
  id: number;
  group_id: number;
  shared_by: string;
  sharer_name: string;
  scope: "meal" | "day" | "week" | "month" | "all";
  scope_start: string | null;
  scope_end: string | null;
  include_shopping: boolean;
  created_at: string;
};

export type GroupListItem = {
  id: number;
  group_id: number;
  share_id: number | null;
  name: string;
  detail: string;
  section: string;
  est_price: number;
  recipe_title: string | null;
  meal_label: string | null;
  plan_date: string | null;
  checked_by: string | null;
  checked_by_name: string | null;
  checked_at: string | null;
  added_by: string;
  created_at: string;
};

export type FollowInfo = {
  following: boolean;
  followers: number;
  following_count: number;
  // False when the follows table is not set up yet.
  available: boolean;
};

// ---------- blog (migration 0010, Phase D) ----------
// Members write blog posts; published posts are public, drafts are the
// author's alone, comments and reports follow the recipe patterns.
// Until migration 0010 runs, reads return empty/not-available and
// writes throw BLOG_SETUP_MESSAGE — /blog shows a friendly empty state.

export const BLOG_CATEGORIES = [
  "Kitchen stories",
  "Tips & tricks",
  "Family recipes",
  "Seasonal",
  "Behind the Rally",
  "Community",
] as const;
export type BlogCategory = (typeof BLOG_CATEGORIES)[number];

export const BLOG_REPORT_REASONS = [
  "Spam or advertising",
  "Inappropriate content",
  "Wrong or misleading",
  "Something else",
] as const;
export type BlogReportReason = (typeof BLOG_REPORT_REASONS)[number];

export const BLOG_SETUP_MESSAGE =
  "The blog isn't set up yet — the database update still needs to run. Check back soon.";

export type BlogPost = {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  category: string;
  status: "draft" | "published";
  cover_url: string | null;
  author_key: string;
  author_name: string;
  author_avatar_url: string | null;
  author_title: string | null;
  author_bio: string;
  mine: boolean;
  comment_count: number;
  created_at: string;
  updated_at: string;
};

/** Machine-translated recipe/blog content (Phase F, api/translate.js). */
export type TranslatedPayload = {
  title?: string;
  description?: string;
  ingredient_names?: string[];
  instructions?: string;
  excerpt?: string;
  body?: string;
};

export type BlogComment = {
  id: number;
  post_id: number;
  author_key: string;
  author_name: string;
  author_avatar_url: string | null;
  author_title: string | null;
  mine: boolean;
  body: string;
  created_at: string;
};

export const GROUP_SETUP_MESSAGE =
  "Groups aren't set up yet — the database update still needs to run. Check back soon.";

// ---------- helpers ----------

type SupabaseRow = Record<string, unknown>;

function fail(message: string): never {
  throw new Error(message);
}

async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

async function requireUserId(): Promise<string> {
  if (!isConfigured) fail("Supabase is not configured yet. Add your keys to .env — see the README.");
  const id = await currentUserId();
  if (!id) fail("Please sign in first.");
  return id;
}

function displayNameFor(user: { user_metadata?: Record<string, unknown>; email?: string }): string {
  const meta = user.user_metadata?.["display_name"];
  if (typeof meta === "string" && meta.trim()) return meta.trim();
  const email = user.email ?? "";
  const local = email.split("@")[0] ?? "";
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : "Cook";
}

/**
 * Make sure the signed-in cook has a profile row (created on first sign-in
 * from their auth record). The prototype seeded a fixed "James Killion"
 * profile; here each cook's profile is their own.
 */
async function ensureProfile(): Promise<{ id: string; display_name: string }> {
  const userId = await requireUserId();
  const { data: existing } = await supabase
    .from("profiles")
    .select("id, display_name")
    .eq("id", userId)
    .maybeSingle();
  if (existing) return existing as { id: string; display_name: string };
  const { data: session } = await supabase.auth.getSession();
  const user = session.session?.user;
  const displayName = user ? displayNameFor(user) : "Cook";
  const { data, error } = await supabase
    .from("profiles")
    .insert({ id: userId, display_name: displayName, joined_date: new Date().toISOString().slice(0, 10) })
    .select("id, display_name")
    .single();
  if (error) fail(`Could not create your profile: ${error.message}`);
  return data as { id: string; display_name: string };
}

async function authorProfiles(): Promise<Map<string, { name: string; avatar_url: string | null }>> {
  const { data, error } = await supabase.from("profiles").select("id, display_name, avatar_path");
  if (error) fail(error.message);
  return new Map(
    (data as SupabaseRow[]).map((p) => [
      p["id"] as string,
      { name: p["display_name"] as string, avatar_url: photoUrl(p["avatar_path"] as string | null) },
    ]),
  );
}

// Tester titles, shown with usernames across the app. Returns an empty
// map when the tester tables are not set up yet.
async function testerTitles(): Promise<Map<string, string>> {
  const { data, error } = await supabase.from("tester_profiles").select("user_id, title");
  if (error) return new Map();
  return new Map(
    ((data ?? []) as SupabaseRow[])
      .filter((t) => typeof t["title"] === "string" && (t["title"] as string).trim())
      .map((t) => [t["user_id"] as string, t["title"] as string]),
  );
}

// Tester tracking (email + checklist) lives in the owner-only
// tester_tracking table (migration 0008) because tester_profiles is
// publicly readable for titles — emails must never sit on it. Until
// 0008 runs, fall back to the old columns so James's checklist keeps
// working; after it runs, the fallback path is never reached.
async function upsertTesterTracking(userId: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await supabase
    .from("tester_tracking")
    .upsert({ user_id: userId, ...patch }, { onConflict: "user_id" });
  if (!error) return;
  if (isMissingTable(error)) {
    const { error: oldError } = await supabase.from("tester_profiles").update(patch).eq("user_id", userId);
    if (oldError) fail(oldError.message);
    return;
  }
  fail(error.message);
}

// True when a Supabase error means the table/column does not exist
// yet — i.e. migrations 0003/0006 have not run. Reads treat this as
// "empty", writes as "not set up yet", never as a crash.
function isMissingTable(error: unknown): boolean {
  const e = error as { message?: string; code?: string } | null;
  const msg = error instanceof Error ? error.message : `${e?.message ?? ""} ${e?.code ?? ""}`;
  return (
    msg.includes("does not exist") ||
    msg.includes("PGRST205") ||
    msg.includes("42P01") ||
    msg.includes("Could not find the table") ||
    msg.includes("Could not find the 'group_id' column") ||
    msg.includes("Could not find the") ||
    msg.includes("PGRST204") ||
    msg.includes("schema cache")
  );
}

// Blog slug from a title: lowercase words joined by hyphens. "new" is
// reserved for the write-post route (/blog/new), so it gets a suffix.
export function blogSlugFor(title: string): string {
  const base = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  const slug = base || "blog-post";
  return slug === "new" ? "new-post" : slug;
}

function blogCoverUrl(coverPath: string | null): string | null {
  if (!coverPath) return null;
  if (/^https?:\/\//.test(coverPath)) return coverPath;
  return photoUrl(coverPath);
}

async function blogAuthorInfo(): Promise<{
  names: Map<string, { name: string; avatar_url: string | null }>;
  bios: Map<string, string>;
  titles: Map<string, string>;
}> {
  const [names, titles, profileRows] = await Promise.all([
    authorProfiles(),
    testerTitles(),
    supabase.from("profiles").select("id, bio"),
  ]);
  const bios = new Map<string, string>(
    ((profileRows.data ?? []) as SupabaseRow[]).map((r) => [r["id"] as string, (r["bio"] as string) ?? ""]),
  );
  return { names, bios, titles };
}

function blogPostFromRow(
  row: SupabaseRow,
  myId: string | null,
  info: Awaited<ReturnType<typeof blogAuthorInfo>>,
  commentCounts: Map<number, number>,
): BlogPost {
  const authorId = row["author_id"] as string;
  const body = (row["body"] as string) ?? "";
  const excerpt = ((row["excerpt"] as string) ?? "").trim();
  return {
    id: row["id"] as number,
    slug: row["slug"] as string,
    title: row["title"] as string,
    excerpt: excerpt || body.replace(/[#>*`_-]/g, "").replace(/\s+/g, " ").trim().slice(0, 180),
    body,
    category: (row["category"] as string) ?? "Kitchen stories",
    status: row["status"] === "published" ? "published" : "draft",
    cover_url: blogCoverUrl(row["cover_path"] as string | null),
    author_key: authorId,
    author_name: info.names.get(authorId)?.name ?? "Unknown cook",
    author_avatar_url: info.names.get(authorId)?.avatar_url ?? null,
    author_title: info.titles.get(authorId) ?? null,
    author_bio: info.bios.get(authorId) ?? "",
    mine: myId !== null && authorId === myId,
    comment_count: commentCounts.get(row["id"] as number) ?? 0,
    created_at: row["created_at"] as string,
    updated_at: (row["updated_at"] as string) ?? (row["created_at"] as string),
  };
}

async function blogCommentCounts(postIds: number[]): Promise<Map<number, number>> {
  const counts = new Map<number, number>();
  if (postIds.length === 0) return counts;
  const { data, error } = await supabase.from("blog_comments").select("post_id").in("post_id", postIds);
  if (error) return counts;
  for (const r of (data ?? []) as SupabaseRow[]) {
    const pid = r["post_id"] as number;
    counts.set(pid, (counts.get(pid) ?? 0) + 1);
  }
  return counts;
}


function groupFromRow(row: SupabaseRow, myId: string | null, myRole: string | null): Group {
  return {
    id: row["id"] as number,
    name: row["name"] as string,
    bio: (row["bio"] as string) ?? (row["description"] as string) ?? "",
    avatar_url: photoUrl(row["avatar_path"] as string | null),
    cover_url: photoUrl(row["cover_path"] as string | null),
    created_by: (row["created_by"] as string) ?? (row["owner_id"] as string),
    privacy: (row["privacy"] as "private" | "public") ?? "private",
    invite_mode: (row["invite_mode"] as "all" | "admins") ?? "admins",
    edit_mode: (row["edit_mode"] as "all" | "admins") ?? "all",
    created_at: row["created_at"] as string,
    member_count: 0,
    my_role: myId !== null && (myRole === "admin" || row["created_by"] === myId || row["owner_id"] === myId) ? "admin" : (myRole as "member" | null),
  };
}

// My memberships (group_id -> role), empty when the tables are missing.
async function myMemberships(): Promise<Map<number, "admin" | "member">> {
  const myId = await currentUserId();
  if (!myId) return new Map();
  const { data, error } = await supabase.from("group_members").select("group_id, role").eq("user_id", myId);
  if (error) return new Map();
  return new Map(
    ((data ?? []) as SupabaseRow[]).map((r) => [r["group_id"] as number, r["role"] as "admin" | "member"]),
  );
}

async function memberCounts(groupIds: number[]): Promise<Map<number, number>> {
  const counts = new Map<number, number>();
  if (groupIds.length === 0) return counts;
  const { data, error } = await supabase.from("group_members").select("group_id").in("group_id", groupIds);
  if (error) return counts;
  for (const r of (data ?? []) as SupabaseRow[]) {
    const gid = r["group_id"] as number;
    counts.set(gid, (counts.get(gid) ?? 0) + 1);
  }
  return counts;
}

async function groupNamesById(groupIds: number[]): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  if (groupIds.length === 0) return map;
  const { data, error } = await supabase.from("groups").select("id, name").in("id", groupIds);
  if (error) return map;
  for (const r of (data ?? []) as SupabaseRow[]) map.set(r["id"] as number, r["name"] as string);
  return map;
}

// One item per planned recipe ingredient, carrying the recipe and meal
// it is for — the snapshot a shared menu's shopping list is built from.
// Unlike getShoppingList (which aggregates across recipes), each row
// stays tied to its recipe so shoppers buy complete recipe sets.
async function buildShareItems(args: {
  from: string;
  to: string;
  plan_id?: number | null;
}): Promise<
  { name: string; detail: string; section: string; est_price: number; recipe_title: string; meal_label: string; plan_date: string }[]
> {
  const myId = await requireUserId();
  let query = supabase
    .from("meal_plans")
    .select("id, plan_date, meal_label, recipe_id, servings")
    .eq("user_id", myId)
    .gte("plan_date", args.from)
    .lte("plan_date", args.to)
    .order("plan_date", { ascending: true });
  if (args.plan_id) query = query.eq("id", args.plan_id);
  const { data: planRows, error: planError } = await query;
  if (planError) fail(planError.message);
  const plans = (planRows ?? []) as SupabaseRow[];
  const recipeIds = [...new Set(plans.map((p) => p["recipe_id"] as number))];
  const { data: recipeRows, error: recipeError } = await supabase
    .from("recipes")
    .select("id, title, servings, ingredients")
    .in("id", recipeIds.length > 0 ? recipeIds : [0]);
  if (recipeError) fail(recipeError.message);
  const recipesById = new Map(
    ((recipeRows ?? []) as SupabaseRow[]).map((r) => [r["id"] as number, r]),
  );
  const items: { name: string; detail: string; section: string; est_price: number; recipe_title: string; meal_label: string; plan_date: string }[] = [];
  for (const plan of plans) {
    const recipe = recipesById.get(plan["recipe_id"] as number);
    if (!recipe) continue;
    const scale = (plan["servings"] as number) / Math.max(1, recipe["servings"] as number);
    for (const ing of (recipe["ingredients"] as Ingredient[]) ?? []) {
      const key = ing.name.trim();
      if (!key) continue;
      const { qty, unit } = parseMeasure(ing.measure);
      const part =
        qty !== null ? `${Math.round(qty * scale * 100) / 100}${unit ? ` ${unit}` : ""}` : ing.measure;
      items.push({
        name: ing.name,
        detail: part,
        section: sectionFor(ing.name),
        est_price: priceFor(ing.name),
        recipe_title: recipe["title"] as string,
        meal_label: plan["meal_label"] as string,
        plan_date: plan["plan_date"] as string,
      });
    }
  }
  return items;
}

async function toCard(
  row: SupabaseRow,
  authorName: string,
  authorAvatarUrl: string | null,
  authorTitle: string | null,
  myId: string | null,
  ratings: Map<number, { sum: number; count: number }>,
): Promise<RecipeCard> {
  const r = ratings.get(row["id"] as number);
  const avg = r && r.count > 0 ? Math.round((r.sum / r.count) * 10) / 10 : null;
  const computed = dietTagsForIngredients((row["ingredients"] as Ingredient[]) ?? []);
  const dietTags = Array.isArray(row["diet_tags"]) ? (row["diet_tags"] as string[]) : [];
  const tags = {
    keto: computed.keto || dietTags.includes("keto"),
    glutenFree: computed.glutenFree || dietTags.includes("gluten-free"),
  };
  return {
    id: row["id"] as number,
    title: row["title"] as string,
    category: row["category"] as string,
    area: row["area"] as string,
    servings: row["servings"] as number,
    time_minutes: row["time_minutes"] as number | null,
    image_url: photoUrl(row["image_path"] as string | null),
    source: row["source"] as string,
    owner_key: row["owner_id"] as string,
    author_name: authorName,
    author_avatar_url: authorAvatarUrl,
    author_title: authorTitle,
    imported: row["owner_id"] === COMMUNITY_ID,
    avg_rating: avg,
    review_count: r?.count ?? 0,
    mine: myId !== null && row["owner_id"] === myId,
    created_at: row["created_at"] as string,
    keto: tags.keto,
    gluten_free: tags.glutenFree,
    prep_minutes: (row["prep_minutes"] as number | null) ?? null,
    cook_minutes: (row["cook_minutes"] as number | null) ?? null,
    difficulty: (row["difficulty"] as string | null) ?? null,
    diet_tags: dietTags,
    status: row["status"] === "draft" ? "draft" : "published",
  };
}

async function ratingsFor(recipeIds: number[]): Promise<Map<number, { sum: number; count: number }>> {
  const map = new Map<number, { sum: number; count: number }>();
  if (recipeIds.length === 0) return map;
  // For the full library, one unfiltered read beats a 3,600-id .in() URL.
  const base = supabase.from("reviews").select("recipe_id, rating");
  const { data, error } = recipeIds.length > 500 ? await base : await base.in("recipe_id", recipeIds);
  if (error) fail(error.message);
  for (const r of data as SupabaseRow[]) {
    const id = r["recipe_id"] as number;
    const entry = map.get(id) ?? { sum: 0, count: 0 };
    entry.sum += r["rating"] as number;
    entry.count += 1;
    map.set(id, entry);
  }
  return map;
}

const photoInput = z
  .object({ dataBase64: z.string().min(1), mimeType: z.string().min(1) })
  .optional();

const blogPostInput = z.object({
  title: z.string().trim().min(1).max(160),
  excerpt: z.string().trim().max(300).default(""),
  body: z.string().max(30000).default(""),
  category: z.enum(BLOG_CATEGORIES).default("Kitchen stories"),
  status: z.enum(["draft", "published"]).default("draft"),
  cover: photoInput,
  // Keep the existing cover when editing without picking a new photo.
  keep_cover: z.boolean().default(false),
});

const ingredientInput = z.object({
  name: z.string().min(1),
  measure: z.string().default(""),
});

// ---------- the API: one method per prototype server action ----------

async function stepPhotoPaths(
  photos: (Photo | null)[],
  keep: (string | null)[],
): Promise<(string | null)[]> {
  const out: (string | null)[] = [];
  for (let i = 0; i < Math.max(photos.length, keep.length); i++) {
    const uploaded = photos[i] ? await uploadPhoto(photos[i] as Photo, "recipes") : null;
    out.push(uploaded ?? keep[i] ?? null);
  }
  while (out.length > 0 && out[out.length - 1] === null) out.pop();
  return out;
}

export const api = {
  async getProfile(): Promise<Profile> {
    const me = await ensureProfile();
    const myId = me.id;
    const { data: profile, error } = await supabase
      .from("profiles")
      .select("display_name, location, bio, joined_date, avatar_path, cover_path")
      .eq("id", myId)
      .single();
    if (error || !profile) fail("Profile couldn't be loaded.");
    const p = profile as SupabaseRow;
    const counts = await Promise.all([
      supabase.from("recipes").select("id", { count: "exact", head: true }).eq("owner_id", myId),
      supabase.from("reviews").select("id", { count: "exact", head: true }).eq("author_id", myId),
      supabase.from("meal_plans").select("id", { count: "exact", head: true }).eq("user_id", myId),
      supabase.from("posts").select("id", { count: "exact", head: true }).eq("author_id", myId),
    ]);
    for (const c of counts) if (c.error) fail(c.error.message);
    return {
      key: myId,
      display_name: p["display_name"] as string,
      location: p["location"] as string,
      bio: p["bio"] as string,
      joined_date: p["joined_date"] as string,
      avatar_url: photoUrl(p["avatar_path"] as string | null),
      cover_url: photoUrl(p["cover_path"] as string | null),
      recipe_count: counts[0].count ?? 0,
      review_count: counts[1].count ?? 0,
      planned_count: counts[2].count ?? 0,
      post_count: counts[3].count ?? 0,
    };
  },

  async updateProfile(args: {
    display_name: string;
    location: string;
    bio: string;
    avatar?: Photo;
    cover?: Photo;
  }): Promise<{ ok: true }> {
    const parsed = z
      .object({
        display_name: z.string().min(1).max(80),
        location: z.string().max(80),
        bio: z.string().max(500),
        avatar: photoInput,
        cover: photoInput,
      })
      .parse(args);
    const me = await ensureProfile();
    const patch: Record<string, unknown> = {
      display_name: parsed.display_name,
      location: parsed.location,
      bio: parsed.bio,
    };
    const avatarPath = await uploadPhoto(parsed.avatar, "avatars");
    if (avatarPath) patch["avatar_path"] = avatarPath;
    const coverPath = await uploadPhoto(parsed.cover, "covers");
    if (coverPath) patch["cover_path"] = coverPath;
    const { error } = await supabase.from("profiles").update(patch).eq("id", me.id);
    if (error) fail(error.message);
    return { ok: true };
  },

  async listRecipes(args: { query?: string; category?: string; diets?: ("keto" | "gluten-free")[]; includeIngredients?: string; excludeIngredients?: string }): Promise<{
    recipes: RecipeCard[];
    categories: string[];
  }> {
    const { query = "", category = "All", diets = [], includeIngredients = "", excludeIngredients = "" } = args;
    const myId = await currentUserId();
    const cols = "id, title, category, area, servings, time_minutes, image_path, source, owner_id, ingredients, created_at";
    let res: { data: unknown; error: { message: string } | null } = await supabase.from("recipes").select(`${cols}, prep_minutes, cook_minutes, difficulty, diet_tags, status`).order("created_at", { ascending: false });
    if (res.error && isMissingTable(res.error))
      res = await supabase.from("recipes").select(cols).order("created_at", { ascending: false });
    if (res.error) fail(res.error.message);
    const rows = ((res.data ?? []) as SupabaseRow[]).filter(
      (r) => r["status"] !== "draft" || r["owner_id"] === myId,
    );
    const names = await authorProfiles();
    const testerTitleMap = await testerTitles();
    const ratings = await ratingsFor(rows.map((r) => r["id"] as number));
    const categories = [...new Set(rows.map((r) => r["category"] as string))].sort();
    const q = query.trim().toLowerCase();
    const filtered = rows.filter((r) => {
      if (category !== "All" && r["category"] !== category) return false;
      if (diets.length > 0) {
        const tags = dietTagsForIngredients((r["ingredients"] as Ingredient[]) ?? []);
        if (diets.includes("keto") && !tags.keto) return false;
        if (diets.includes("gluten-free") && !tags.glutenFree) return false;
      }
      const inc = includeIngredients.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
      const exc = excludeIngredients.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
      const names = ((r["ingredients"] as Ingredient[]) ?? []).map((i) => i.name.toLowerCase());
      if (inc.some((w) => !names.some((n) => n.includes(w)))) return false;
      if (exc.some((w) => names.some((n) => n.includes(w)))) return false;
      if (!q) return true;
      const ingredients = (r["ingredients"] as Ingredient[]) ?? [];
      return (
        (r["title"] as string).toLowerCase().includes(q) ||
        (r["category"] as string).toLowerCase().includes(q) ||
        (r["area"] as string).toLowerCase().includes(q) ||
        ingredients.some((i) => i.name.toLowerCase().includes(q))
      );
    });
    const cards: RecipeCard[] = [];
    for (const row of filtered) {
      cards.push(
        await toCard(
          row,
          names.get(row["owner_id"] as string)?.name ?? "Unknown cook",
          names.get(row["owner_id"] as string)?.avatar_url ?? null,
          testerTitleMap.get(row["owner_id"] as string) ?? null,
          myId,
          ratings,
        ),
      );
    }
    cards.sort((a, b) => (b.avg_rating ?? 0) - (a.avg_rating ?? 0) || b.id - a.id);
    return { recipes: cards, categories };
  },

  // Home page (Phase B): featured + latest recipes, featured chefs and
  // community counts in one light read (no ingredients/instructions).
  async homeData(): Promise<{
    featured: RecipeCard[];
    latest: RecipeCard[];
    chefs: { id: string; name: string; avatar_url: string | null; recipe_count: number }[];
    counts: { recipes: number; cooks: number; categories: number };
  }> {
    const myId = await currentUserId();
    const cols = "id, title, category, area, servings, time_minutes, image_path, source, owner_id, created_at";
    let res: { data: unknown; error: { message: string } | null } = await supabase.from("recipes").select(`${cols}, prep_minutes, cook_minutes, difficulty, diet_tags, status`).order("created_at", { ascending: false });
    if (res.error && isMissingTable(res.error))
      res = await supabase.from("recipes").select(cols).order("created_at", { ascending: false });
    if (res.error) fail(res.error.message);
    const rows = ((res.data ?? []) as SupabaseRow[]).filter((r) => r["status"] !== "draft");
    const names = await authorProfiles();
    const testerTitleMap = await testerTitles();
    const ratings = await ratingsFor(rows.map((r) => r["id"] as number));
    const cards: RecipeCard[] = [];
    for (const row of rows) {
      cards.push(
        await toCard(
          { ...row, ingredients: [] },
          names.get(row["owner_id"] as string)?.name ?? "Unknown cook",
          names.get(row["owner_id"] as string)?.avatar_url ?? null,
          testerTitleMap.get(row["owner_id"] as string) ?? null,
          myId,
          ratings,
        ),
      );
    }
    const featured = cards
      .filter((c) => c.image_url)
      .sort((a, b) => (b.avg_rating ?? 0) - (a.avg_rating ?? 0) || b.review_count - a.review_count || b.id - a.id)
      .slice(0, 6);
    const latest = [...cards]
      .sort((a, b) => Number(a.imported) - Number(b.imported) || b.created_at.localeCompare(a.created_at))
      .slice(0, 6);
    const byOwner = new Map<string, number>();
    for (const c of cards) if (!c.imported) byOwner.set(c.owner_key, (byOwner.get(c.owner_key) ?? 0) + 1);
    const chefs = [...byOwner.entries()]
      .map(([id, recipe_count]) => ({
        id,
        name: names.get(id)?.name ?? "Unknown cook",
        avatar_url: names.get(id)?.avatar_url ?? null,
        recipe_count,
      }))
      .sort((a, b) => b.recipe_count - a.recipe_count)
      .slice(0, 8);
    return {
      featured,
      latest,
      chefs,
      counts: {
        recipes: cards.length,
        cooks: names.size,
        categories: new Set(cards.map((c) => c.category)).size,
      },
    };
  },

  async getRecipe(args: { id: number }): Promise<RecipeDetail> {
    const { id } = z.object({ id: z.number().int().positive() }).parse(args);
    const myId = await currentUserId();
    const { data, error } = await supabase.from("recipes").select("*").eq("id", id).single();
    if (error || !data) fail("Recipe not found.");
    const row = data as SupabaseRow;
    const names = await authorProfiles();
    const testerTitleMap = await testerTitles();
    const ratings = await ratingsFor([id]);
    const card = await toCard(
      row,
      names.get(row["owner_id"] as string)?.name ?? "Unknown cook",
      names.get(row["owner_id"] as string)?.avatar_url ?? null,
      testerTitleMap.get(row["owner_id"] as string) ?? null,
      myId,
      ratings,
    );
    const ingredients = (row["ingredients"] as Ingredient[]) ?? [];
    const { data: revRows, error: revError } = await supabase
      .from("reviews")
      .select("*")
      .eq("recipe_id", id)
      .order("created_at", { ascending: false });
    if (revError) fail(revError.message);
    return {
      recipe: {
        ...card,
        description: row["description"] as string,
        source_url: row["source_url"] as string | null,
        ingredients,
        instructions: row["instructions"] as string,
        step_photo_urls: (Array.isArray(row["step_photo_paths"]) ? (row["step_photo_paths"] as (string | null)[]) : []).map((p) => photoUrl(p)),
        nutrition: estimateNutrition(ingredients, row["servings"] as number),
      },
      reviews: ((revRows ?? []) as SupabaseRow[]).map((r) => ({
        id: r["id"] as number,
        author_name: r["author_name"] as string,
        author_title: testerTitleMap.get(r["author_id"] as string) ?? null,
        mine: myId !== null && r["author_id"] === myId,
        rating: r["rating"] as number,
        comment: r["comment"] as string,
        photo_url: photoUrl(r["photo_path"] as string | null),
        created_at: r["created_at"] as string,
      })),
    };
  },

  async createRecipe(args: {
    title: string;
    description?: string;
    category: string;
    area?: string;
    servings: number;
    time_minutes?: number | null;
    ingredients: Ingredient[];
    instructions: string;
    photo?: Photo;
    prep_minutes?: number | null;
    cook_minutes?: number | null;
    difficulty?: string | null;
    diet_tags?: string[];
    status?: "draft" | "published";
    step_photos?: (Photo | null)[];
    keep_step_photo_paths?: (string | null)[];
  }): Promise<{ id: number }> {
    const parsed = z
      .object({
        title: z.string().min(1).max(120),
        description: z.string().max(600).default(""),
        category: z.string().min(1).max(40),
        area: z.string().max(60).default(""),
        servings: z.number().int().min(1).max(50),
        time_minutes: z.number().int().min(0).max(1440).nullable().default(null),
        ingredients: z.array(ingredientInput).min(1).max(60),
        instructions: z.string().min(1),
        photo: photoInput,
        prep_minutes: z.number().int().min(0).max(1440).nullable().default(null),
        cook_minutes: z.number().int().min(0).max(1440).nullable().default(null),
        difficulty: z.enum(["Easy", "Medium", "Hard"]).nullable().default(null),
        diet_tags: z.array(z.enum(["keto", "gluten-free"])).default([]),
        status: z.enum(["draft", "published"]).default("published"),
        step_photos: z.array(z.object({ dataBase64: z.string().min(1), mimeType: z.string().min(1) }).nullable()).max(40).default([]),
        keep_step_photo_paths: z.array(z.string().nullable()).max(40).default([]),
      })
      .parse(args);
    const me = await ensureProfile();
    const imagePath = await uploadPhoto(parsed.photo, "recipes");
    const base = {
      title: parsed.title,
      description: parsed.description,
      category: parsed.category,
      area: parsed.area,
      servings: parsed.servings,
      time_minutes: parsed.time_minutes ?? ((parsed.prep_minutes ?? 0) + (parsed.cook_minutes ?? 0) || null),
      image_path: imagePath,
      source: "user",
      owner_id: me.id,
      ingredients: parsed.ingredients,
      instructions: parsed.instructions,
    };
    const extended = {
      ...base,
      prep_minutes: parsed.prep_minutes,
      cook_minutes: parsed.cook_minutes,
      difficulty: parsed.difficulty,
      diet_tags: parsed.diet_tags,
      status: parsed.status,
      step_photo_paths: await stepPhotoPaths(parsed.step_photos, parsed.keep_step_photo_paths),
    };
    let res: { data: unknown; error: { message: string } | null } =
      await supabase.from("recipes").insert(extended).select("id").single();
    if (res.error && isMissingTable(res.error))
      res = await supabase.from("recipes").insert(base).select("id").single();
    if (res.error || !res.data) fail(res.error?.message ?? "Could not save the recipe.");
    return { id: (res.data as SupabaseRow)["id"] as number };
  },

  async updateRecipe(args: {
    id: number;
    title: string;
    description?: string;
    category: string;
    area?: string;
    servings: number;
    time_minutes?: number | null;
    ingredients: Ingredient[];
    instructions: string;
    photo?: Photo;
    prep_minutes?: number | null;
    cook_minutes?: number | null;
    difficulty?: string | null;
    diet_tags?: string[];
    status?: "draft" | "published";
    step_photos?: (Photo | null)[];
    keep_step_photo_paths?: (string | null)[];
  }): Promise<{ ok: true }> {
    const parsed = z
      .object({
        id: z.number().int().positive(),
        title: z.string().min(1).max(120),
        description: z.string().max(600).default(""),
        category: z.string().min(1).max(40),
        area: z.string().max(60).default(""),
        servings: z.number().int().min(1).max(50),
        time_minutes: z.number().int().min(0).max(1440).nullable().default(null),
        ingredients: z.array(ingredientInput).min(1).max(60),
        instructions: z.string().min(1),
        photo: photoInput,
        prep_minutes: z.number().int().min(0).max(1440).nullable().default(null),
        cook_minutes: z.number().int().min(0).max(1440).nullable().default(null),
        difficulty: z.enum(["Easy", "Medium", "Hard"]).nullable().default(null),
        diet_tags: z.array(z.enum(["keto", "gluten-free"])).default([]),
        status: z.enum(["draft", "published"]).default("published"),
        step_photos: z.array(z.object({ dataBase64: z.string().min(1), mimeType: z.string().min(1) }).nullable()).max(40).default([]),
        keep_step_photo_paths: z.array(z.string().nullable()).max(40).default([]),
      })
      .parse(args);
    const myId = await requireUserId();
    const { data: row, error: readError } = await supabase
      .from("recipes")
      .select("owner_id")
      .eq("id", parsed.id)
      .single();
    if (readError || !row) fail("Recipe not found.");
    if ((row as SupabaseRow)["owner_id"] !== myId) fail("You can only edit recipes you added.");
    const patch: Record<string, unknown> = {
      title: parsed.title,
      description: parsed.description,
      category: parsed.category,
      area: parsed.area,
      servings: parsed.servings,
      time_minutes: parsed.time_minutes,
      ingredients: parsed.ingredients,
      instructions: parsed.instructions,
    };
    const imagePath = await uploadPhoto(parsed.photo, "recipes");
    if (imagePath) patch["image_path"] = imagePath;
    if (parsed.time_minutes === null && (parsed.prep_minutes || parsed.cook_minutes))
      patch["time_minutes"] = (parsed.prep_minutes ?? 0) + (parsed.cook_minutes ?? 0);
    const extended = {
      ...patch,
      prep_minutes: parsed.prep_minutes,
      cook_minutes: parsed.cook_minutes,
      difficulty: parsed.difficulty,
      diet_tags: parsed.diet_tags,
      status: parsed.status,
      step_photo_paths: await stepPhotoPaths(parsed.step_photos, parsed.keep_step_photo_paths),
    };
    let res: { data: unknown; error: { message: string } | null } =
      await supabase.from("recipes").update(extended).eq("id", parsed.id);
    if (res.error && isMissingTable(res.error))
      res = await supabase.from("recipes").update(patch).eq("id", parsed.id);
    if (res.error) fail(res.error.message);
    return { ok: true };
  },

  async deleteRecipe(args: { id: number }): Promise<{ ok: true }> {
    const { id } = z.object({ id: z.number().int().positive() }).parse(args);
    const myId = await requireUserId();
    const { data: row, error: readError } = await supabase
      .from("recipes")
      .select("owner_id")
      .eq("id", id)
      .single();
    if (readError || !row) fail("Recipe not found.");
    if ((row as SupabaseRow)["owner_id"] !== myId) fail("You can only remove recipes you added.");
    // Reviews and meal-plan entries cascade from the foreign keys.
    const { error } = await supabase.from("recipes").delete().eq("id", id);
    if (error) fail(error.message);
    return { ok: true };
  },

  // Account favorites (migration 0011). account=false means the table
  // is not set up yet (or signed out) — the UI keeps device-local saves.
  async listFavoriteIds(): Promise<{ ids: number[]; account: boolean }> {
    const myId = await currentUserId();
    if (!myId) return { ids: [], account: false };
    const { data, error } = await supabase
      .from("favorites")
      .select("recipe_id")
      .eq("user_id", myId)
      .order("created_at", { ascending: false });
    if (error) {
      if (isMissingTable(error)) return { ids: [], account: false };
      fail(error.message);
    }
    return { ids: ((data ?? []) as SupabaseRow[]).map((r) => r["recipe_id"] as number), account: true };
  },

  async setFavorite(args: { recipe_id: number; favorite: boolean }): Promise<{ ok: true; account: boolean }> {
    const { recipe_id, favorite } = z
      .object({ recipe_id: z.number().int().positive(), favorite: z.boolean() })
      .parse(args);
    const myId = await currentUserId();
    if (!myId) return { ok: true, account: false };
    const res = favorite
      ? await supabase.from("favorites").upsert({ user_id: myId, recipe_id }, { onConflict: "user_id,recipe_id" })
      : await supabase.from("favorites").delete().eq("user_id", myId).eq("recipe_id", recipe_id);
    if (res.error) {
      if (isMissingTable(res.error)) return { ok: true, account: false };
      fail(res.error.message);
    }
    return { ok: true, account: true };
  },

  // Profile language (migration 0012). Returns null when signed out or
  // the column is not set up yet — the device choice still applies.
  async getLanguage(): Promise<string | null> {
    const myId = await currentUserId();
    if (!myId) return null;
    const { data, error } = await supabase
      .from("profiles")
      .select("language")
      .eq("id", myId)
      .maybeSingle();
    if (error || !data) return null;
    const lang = (data as SupabaseRow)["language"];
    return typeof lang === "string" ? lang : null;
  },

  async setLanguage(args: { language: string }): Promise<{ ok: true }> {
    const { language } = z.object({ language: z.string().min(2).max(5) }).parse(args);
    const myId = await currentUserId();
    if (!myId) return { ok: true };
    // Best-effort: before migration 0012 runs this errors and is ignored.
    await supabase.from("profiles").update({ language }).eq("id", myId);
    return { ok: true };
  },

  // Content translation (Phase F): server endpoint translates a
  // published recipe/blog post and caches it (migration 0012).
  // status "setup" = Google key not configured yet; UI shows a friendly
  // message instead of an error.
  async translateContent(args: {
    entity_type: "recipe" | "blog";
    entity_id: number;
    lang: string;
  }): Promise<
    | { status: "ok"; payload: TranslatedPayload; cached: boolean }
    | { status: "setup" | "error"; message: string }
  > {
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
      const data = (await res.json().catch(() => null)) as {
        payload?: TranslatedPayload;
        cached?: boolean;
        error?: string;
        message?: string;
      } | null;
      if (res.ok && data?.payload) {
        return { status: "ok", payload: data.payload, cached: Boolean(data.cached) };
      }
      if (data?.error === "not_configured") {
        return { status: "setup", message: data.message ?? "Translation is being set up — check back soon." };
      }
      return { status: "error", message: data?.message ?? "Translation hiccuped — try again in a bit." };
    } catch {
      return { status: "error", message: "Translation hiccuped — try again in a bit." };
    }
  },

  async addReview(args: {
    recipe_id: number;
    rating: number;
    comment?: string;
    photo?: Photo;
  }): Promise<{ id: number }> {
    const parsed = z
      .object({
        recipe_id: z.number().int().positive(),
        rating: z.number().int().min(1).max(5),
        comment: z.string().max(1000).default(""),
        photo: photoInput,
      })
      .parse(args);
    const me = await ensureProfile();
    const photoPath = await uploadPhoto(parsed.photo, "reviews");
    const { data, error } = await supabase
      .from("reviews")
      .insert({
        recipe_id: parsed.recipe_id,
        author_id: me.id,
        author_name: me.display_name,
        rating: parsed.rating,
        comment: parsed.comment,
        photo_path: photoPath,
      })
      .select("id")
      .single();
    if (error || !data) fail(error?.message ?? "Could not save the review.");
    return { id: (data as SupabaseRow)["id"] as number };
  },

  async deleteReview(args: { id: number }): Promise<{ ok: true }> {
    const { id } = z.object({ id: z.number().int().positive() }).parse(args);
    const myId = await requireUserId();
    const { data: row, error: readError } = await supabase
      .from("reviews")
      .select("author_id")
      .eq("id", id)
      .single();
    if (readError || !row) fail("Review not found.");
    if ((row as SupabaseRow)["author_id"] !== myId) fail("You can only remove your own reviews.");
    const { error } = await supabase.from("reviews").delete().eq("id", id);
    if (error) fail(error.message);
    return { ok: true };
  },

  async addReport(args: {
    recipe_id: number;
    reason: string;
    note?: string;
  }): Promise<{ id: number }> {
    const parsed = z
      .object({
        recipe_id: z.number().int().positive(),
        reason: z.enum(REPORT_REASONS),
        note: z.string().max(1000).default(""),
      })
      .parse(args);
    const me = await ensureProfile();
    const { data, error } = await supabase
      .from("recipe_reports")
      .insert({
        recipe_id: parsed.recipe_id,
        reporter_id: me.id,
        reporter_name: me.display_name,
        reason: parsed.reason,
        note: parsed.note,
      })
      .select("id")
      .single();
    if (error || !data) fail(error?.message ?? "Could not save the report.");
    return { id: (data as SupabaseRow)["id"] as number };
  },

  async listReports(): Promise<{ reports: Report[] }> {
    const { data, error } = await supabase
      .from("recipe_reports")
      .select("id, recipe_id, reporter_name, reason, note, status, created_at, recipes(title)")
      .in("status", ["open", "reviewed"])
      .order("created_at", { ascending: false });
    if (error) fail(error.message);
    const reports: Report[] = ((data ?? []) as SupabaseRow[]).map((r) => ({
      id: r["id"] as number,
      recipe_id: r["recipe_id"] as number,
      recipe_title: ((r["recipes"] as SupabaseRow | null)?.["title"] as string) ?? "Unknown recipe",
      reporter_name: r["reporter_name"] as string,
      reason: r["reason"] as ReportReason,
      note: r["note"] as string,
      status: r["status"] as "open" | "reviewed" | "resolved",
      created_at: r["created_at"] as string,
    }));
    return { reports };
  },

  async setReportStatus(args: { id: number; status: "reviewed" | "resolved" }): Promise<{ ok: true }> {
    const parsed = z
      .object({ id: z.number().int().positive(), status: z.enum(["reviewed", "resolved"]) })
      .parse(args);
    const { error } = await supabase
      .from("recipe_reports")
      .update({ status: parsed.status })
      .eq("id", parsed.id);
    if (error) fail(error.message);
    return { ok: true };
  },

  async getMyTesterStatus(): Promise<TesterStatus> {
    const me = await ensureProfile();
    const [testerRow, requestRow] = await Promise.all([
      supabase
        .from("tester_profiles")
        .select("user_id, title")
        .eq("user_id", me.id)
        .maybeSingle(),
      supabase
        .from("tester_requests")
        .select("id")
        .eq("user_id", me.id)
        .eq("status", "pending")
        .maybeSingle(),
    ]);
    // If the tester tables are not set up yet, treat everyone as not-a-tester.
    if (testerRow.error || requestRow.error) {
      return { isTester: false, hasPendingRequest: false, title: null };
    }
    return {
      isTester: testerRow.data !== null,
      hasPendingRequest: requestRow.data !== null,
      title: (testerRow.data?.["title"] as string | null) ?? null,
    };
  },

  async requestTesterAccess(args: {
    full_name: string;
    email: string;
    discord_username: string;
    reason: string;
  }): Promise<{ ok: true }> {
    const parsed = z
      .object({
        full_name: z.string().trim().min(1).max(100),
        email: z.string().trim().email().max(200),
        discord_username: z.string().trim().min(1).max(100),
        reason: z.string().trim().min(1).max(1000),
      })
      .parse(args);
    const me = await ensureProfile();
    const { error } = await supabase.from("tester_requests").insert({
      user_id: me.id,
      requester_name: me.display_name,
      full_name: parsed.full_name,
      email: parsed.email,
      discord_username: parsed.discord_username,
      reason: parsed.reason,
    });
    if (error) {
      if (error.message.includes("tester_requests_one_pending_idx")) {
        fail("You've already asked — James will approve you soon.");
      }
      fail("Tester sign-ups aren't open yet — check back soon.");
    }
    return { ok: true };
  },

  async listTesterRequests(): Promise<{ requests: TesterRequest[] }> {
    const { data, error } = await supabase
      .from("tester_requests")
      .select("id, user_id, requester_name, full_name, email, discord_username, reason, status, created_at")
      .eq("status", "pending")
      .order("created_at", { ascending: false });
    if (error) fail(error.message);
    const requests: TesterRequest[] = ((data ?? []) as SupabaseRow[]).map((r) => ({
      id: r["id"] as number,
      user_id: r["user_id"] as string,
      requester_name: r["requester_name"] as string,
      full_name: r["full_name"] as string,
      email: r["email"] as string,
      discord_username: r["discord_username"] as string,
      reason: r["reason"] as string,
      status: r["status"] as "pending" | "approved" | "declined",
      created_at: r["created_at"] as string,
    }));
    return { requests };
  },

  async listTesters(): Promise<{ testers: Tester[] }> {
    const { data, error } = await supabase
      .from("tester_profiles")
      .select("user_id, title, granted_at, profiles(display_name)")
      .order("granted_at", { ascending: false });
    if (error) fail(error.message);
    // Tracking from the owner-only table (0008); before it runs, the old
    // columns on tester_profiles still hold it.
    let tracking = new Map<string, SupabaseRow>();
    const { data: trackRows, error: trackError } = await supabase
      .from("tester_tracking")
      .select("user_id, email, google_added_at, optin_email_sent_at, opted_in_at");
    if (!trackError) {
      tracking = new Map(((trackRows ?? []) as SupabaseRow[]).map((r) => [r["user_id"] as string, r]));
    } else {
      const { data: oldRows } = await supabase
        .from("tester_profiles")
        .select("user_id, email, google_added_at, optin_email_sent_at, opted_in_at");
      tracking = new Map(((oldRows ?? []) as SupabaseRow[]).map((r) => [r["user_id"] as string, r]));
    }
    const testers: Tester[] = ((data ?? []) as SupabaseRow[]).map((t) => {
      const tr = tracking.get(t["user_id"] as string);
      return {
        user_id: t["user_id"] as string,
        display_name: ((t["profiles"] as SupabaseRow | null)?.["display_name"] as string) ?? "Unknown cook",
        title: (t["title"] as string | null) ?? null,
        granted_at: t["granted_at"] as string,
        email: (tr?.["email"] as string | null) ?? null,
        google_added_at: (tr?.["google_added_at"] as string | null) ?? null,
        optin_email_sent_at: (tr?.["optin_email_sent_at"] as string | null) ?? null,
        opted_in_at: (tr?.["opted_in_at"] as string | null) ?? null,
      };
    });
    return { testers };
  },

  // Owner records a tester's email (used for the Google list and the
  // opt-in email). Empty string clears it.
  async setTesterEmail(args: { user_id: string; email: string }): Promise<{ ok: true }> {
    const parsed = z.object({ user_id: z.string().uuid(), email: z.string().trim().max(200) }).parse(args);
    await upsertTesterTracking(parsed.user_id, { email: parsed.email || null });
    return { ok: true };
  },

  // Owner marks a tester as added to the Google Play closed-test list.
  // Google's API only accepts Google Groups for testers, so the site
  // cannot add an individual email itself — the owner adds them in Play
  // Console and taps this to record it.
  async markTesterGoogleAdded(args: { user_id: string }): Promise<{ ok: true }> {
    const parsed = z.object({ user_id: z.string().uuid() }).parse(args);
    await upsertTesterTracking(parsed.user_id, { google_added_at: new Date().toISOString() });
    return { ok: true };
  },

  // Owner marks the opt-in email as sent to a tester.
  async markTesterEmailSent(args: { user_id: string }): Promise<{ ok: true }> {
    const parsed = z.object({ user_id: z.string().uuid() }).parse(args);
    await upsertTesterTracking(parsed.user_id, { optin_email_sent_at: new Date().toISOString() });
    return { ok: true };
  },

  // Owner marks a tester as opted in on Google Play (or clears it).
  async markTesterOptedIn(args: { user_id: string; opted_in: boolean }): Promise<{ ok: true }> {
    const parsed = z.object({ user_id: z.string().uuid(), opted_in: z.boolean() }).parse(args);
    await upsertTesterTracking(parsed.user_id, {
      opted_in_at: parsed.opted_in ? new Date().toISOString() : null,
    });
    return { ok: true };
  },

  async approveTesterRequest(args: { id: number; user_id: string }): Promise<{ ok: true }> {
    const parsed = z
      .object({ id: z.number().int().positive(), user_id: z.string().uuid() })
      .parse(args);
    // Carry the email from the application into the tester row so the
    // owner can use it for the Google list and the opt-in email.
    const { data: reqRow } = await supabase
      .from("tester_requests")
      .select("email")
      .eq("id", parsed.id)
      .maybeSingle();
    const reqEmail = ((reqRow as SupabaseRow | null)?.["email"] as string | null) ?? null;
    // Idempotent: the cook may already be a tester (added directly before
    // the owner saw the request). A plain insert would fail on the duplicate
    // user_id and leave the request stuck as pending forever, so an existing
    // tester row is left untouched and the request is still approved.
    const { error: grantError } = await supabase
      .from("tester_profiles")
      .upsert({ user_id: parsed.user_id }, { onConflict: "user_id", ignoreDuplicates: true });
    if (grantError) fail(grantError.message);
    if (reqEmail) await upsertTesterTracking(parsed.user_id, { email: reqEmail });
    const { error } = await supabase
      .from("tester_requests")
      .update({ status: "approved" })
      .eq("id", parsed.id);
    if (error) fail(error.message);
    return { ok: true };
  },

  async declineTesterRequest(args: { id: number }): Promise<{ ok: true }> {
    const parsed = z.object({ id: z.number().int().positive() }).parse(args);
    const { error } = await supabase
      .from("tester_requests")
      .update({ status: "declined" })
      .eq("id", parsed.id);
    if (error) fail(error.message);
    return { ok: true };
  },

  async revokeTester(args: { user_id: string }): Promise<{ ok: true }> {
    const parsed = z.object({ user_id: z.string().uuid() }).parse(args);
    const { error } = await supabase.from("tester_profiles").delete().eq("user_id", parsed.user_id);
    if (error) fail(error.message);
    return { ok: true };
  },

  // Owner finds a cook by username and makes them a tester directly,
  // without waiting for an application.
  async grantTester(args: { user_id: string }): Promise<{ ok: true }> {
    const parsed = z.object({ user_id: z.string().uuid() }).parse(args);
    const { error } = await supabase.from("tester_profiles").insert({ user_id: parsed.user_id });
    if (error) fail(error.message);
    return { ok: true };
  },

  async searchProfiles(args: { query: string }): Promise<{ profiles: { id: string; display_name: string }[] }> {
    const q = z.object({ query: z.string().trim().min(1).max(100) }).parse(args).query;
    const { data, error } = await supabase
      .from("profiles")
      .select("id, display_name")
      .ilike("display_name", `%${q}%`)
      .order("display_name", { ascending: true })
      .limit(10);
    if (error) fail(error.message);
    return {
      profiles: ((data ?? []) as SupabaseRow[]).map((p) => ({
        id: p["id"] as string,
        display_name: p["display_name"] as string,
      })),
    };
  },

  async setMyTesterTitle(args: { title: string }): Promise<{ ok: true }> {
    const parsed = z.object({ title: z.enum(TESTER_TITLES) }).parse(args);
    const me = await ensureProfile();
    const { error } = await supabase
      .from("tester_profiles")
      .update({ title: parsed.title })
      .eq("user_id", me.id);
    if (error) fail(error.message);
    return { ok: true };
  },

  async listPlans(args: { from: string; to: string }): Promise<{ plans: Plan[] }> {
    const { from, to } = z.object({ from: z.string(), to: z.string() }).parse(args);
    const myId = await requireUserId();
    const { data, error } = await supabase
      .from("meal_plans")
      .select("*")
      .eq("user_id", myId)
      .gte("plan_date", from)
      .lte("plan_date", to)
      .order("plan_date", { ascending: true })
      .order("id", { ascending: true });
    if (error) fail(error.message);
    const rows = (data ?? []) as SupabaseRow[];
    const recipeIds = [...new Set(rows.map((p) => p["recipe_id"] as number))];
    const { data: recipes, error: recipeError } = await supabase
      .from("recipes")
      .select("id, title, image_path")
      .in("id", recipeIds.length > 0 ? recipeIds : [0]);
    if (recipeError) fail(recipeError.message);
    const byId = new Map(
      ((recipes ?? []) as SupabaseRow[]).map((r) => [r["id"] as number, r]),
    );
    const plans: Plan[] = [];
    for (const p of rows) {
      const recipe = byId.get(p["recipe_id"] as number);
      if (!recipe) continue;
      plans.push({
        id: p["id"] as number,
        plan_date: p["plan_date"] as string,
        meal_label: p["meal_label"] as string,
        recipe_id: p["recipe_id"] as number,
        recipe_title: recipe["title"] as string,
        image_url: photoUrl(recipe["image_path"] as string | null),
        servings: p["servings"] as number,
      });
    }
    return { plans };
  },

  async addPlan(args: {
    plan_date: string;
    meal_label: string;
    recipe_id: number;
    servings: number;
  }): Promise<{ id: number }> {
    const parsed = z
      .object({
        plan_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        meal_label: z.string().min(1).max(40),
        recipe_id: z.number().int().positive(),
        servings: z.number().int().min(1).max(50),
      })
      .parse(args);
    const myId = await requireUserId();
    const { data, error } = await supabase
      .from("meal_plans")
      .insert({
        user_id: myId,
        plan_date: parsed.plan_date,
        meal_label: parsed.meal_label,
        recipe_id: parsed.recipe_id,
        servings: parsed.servings,
      })
      .select("id")
      .single();
    if (error || !data) fail(error?.message ?? "Could not add to the plan.");
    return { id: (data as SupabaseRow)["id"] as number };
  },

  async removePlan(args: { id: number }): Promise<{ ok: true }> {
    const { id } = z.object({ id: z.number().int().positive() }).parse(args);
    await requireUserId();
    const { error } = await supabase.from("meal_plans").delete().eq("id", id);
    if (error) fail(error.message);
    return { ok: true };
  },

  async getShoppingList(args: { from: string; to: string }): Promise<ShoppingData> {
    const { from, to } = z.object({ from: z.string(), to: z.string() }).parse(args);
    const myId = await requireUserId();
    const { data: planRows, error: planError } = await supabase
      .from("meal_plans")
      .select("recipe_id, servings")
      .eq("user_id", myId)
      .gte("plan_date", from)
      .lte("plan_date", to);
    if (planError) fail(planError.message);
    const plans = (planRows ?? []) as SupabaseRow[];
    const recipeIds = [...new Set(plans.map((p) => p["recipe_id"] as number))];
    const { data: recipeRows, error: recipeError } = await supabase
      .from("recipes")
      .select("id, title, servings, ingredients")
      .in("id", recipeIds.length > 0 ? recipeIds : [0]);
    if (recipeError) fail(recipeError.message);
    const recipesById = new Map(
      ((recipeRows ?? []) as SupabaseRow[]).map((r) => [r["id"] as number, r]),
    );

    type Agg = { name: string; parts: string[]; recipes: Set<string> };
    const byKey = new Map<string, Agg>();
    for (const plan of plans) {
      const recipe = recipesById.get(plan["recipe_id"] as number);
      if (!recipe) continue;
      const scale = (plan["servings"] as number) / Math.max(1, recipe["servings"] as number);
      for (const ing of (recipe["ingredients"] as Ingredient[]) ?? []) {
        const key = ing.name.trim().toLowerCase();
        if (!key) continue;
        const { qty, unit } = parseMeasure(ing.measure);
        const part =
          qty !== null ? `${Math.round(qty * scale * 100) / 100}${unit ? ` ${unit}` : ""}` : ing.measure;
        const existing = byKey.get(key);
        if (existing) {
          if (part) existing.parts.push(part);
          existing.recipes.add(recipe["title"] as string);
        } else {
          byKey.set(key, {
            name: ing.name,
            parts: part ? [part] : [],
            recipes: new Set([recipe["title"] as string]),
          });
        }
      }
    }

    const { data: checkRows, error: checkError } = await supabase
      .from("shopping_checks")
      .select("item_key")
      .eq("user_id", myId);
    if (checkError) fail(checkError.message);
    const checkSet = new Set(((checkRows ?? []) as SupabaseRow[]).map((c) => c["item_key"] as string));
    const { data: customRows, error: customError } = await supabase
      .from("shopping_custom")
      .select("*")
      .eq("user_id", myId)
      .eq("range_start", from);
    if (customError) fail(customError.message);

    type Item = { name: string; detail: string; est_price: number; checked: boolean; custom_id: number | null };
    const bySection = new Map<string, Item[]>();
    const push = (section: string, item: Item) => {
      const list = bySection.get(section) ?? [];
      list.push(item);
      bySection.set(section, list);
    };
    let total = 0;
    for (const [key, agg] of byKey) {
      const section = sectionFor(agg.name);
      const price = priceFor(agg.name);
      total += price;
      push(section, {
        name: agg.name,
        detail: `${agg.parts.slice(0, 3).join(" + ")}${agg.parts.length > 3 ? " …" : ""} · for ${[...agg.recipes].slice(0, 2).join(", ")}${agg.recipes.size > 2 ? " +" + (agg.recipes.size - 2) + " more" : ""}`,
        est_price: price,
        checked: checkSet.has(`${from}|${key}`),
        custom_id: null,
      });
    }
    for (const c of (customRows ?? []) as SupabaseRow[]) {
      const price = priceFor(c["name"] as string);
      total += price;
      push(c["section"] as string, {
        name: c["name"] as string,
        detail: "Added by you",
        est_price: price,
        checked: checkSet.has(`${from}|custom:${c["id"] as number}`),
        custom_id: c["id"] as number,
      });
    }
    const order = ["Produce", "Meat & Seafood", "Dairy & Eggs", "Bakery", "Pantry", "Frozen"];
    const sections = [...bySection.entries()]
      .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
      .map(([section, items]) => ({
        section,
        items: items.sort((a, b) => a.name.localeCompare(b.name)),
      }));
    const itemCount = sections.reduce((n, s) => n + s.items.length, 0);
    return { sections, total_est: Math.round(total * 100) / 100, item_count: itemCount };
  },

  async toggleShoppingItem(args: {
    range_start: string;
    item_name: string;
    checked: boolean;
  }): Promise<{ ok: true }> {
    const parsed = z
      .object({
        range_start: z.string(),
        item_name: z.string().min(1),
        checked: z.boolean(),
      })
      .parse(args);
    const myId = await requireUserId();
    const key = `${parsed.range_start}|${parsed.item_name.trim().toLowerCase()}`;
    const { error: deleteError } = await supabase
      .from("shopping_checks")
      .delete()
      .eq("user_id", myId)
      .eq("item_key", key);
    if (deleteError) fail(deleteError.message);
    if (parsed.checked) {
      const { error } = await supabase
        .from("shopping_checks")
        .insert({ user_id: myId, item_key: key, checked: true });
      if (error) fail(error.message);
    }
    return { ok: true };
  },

  async addCustomShoppingItem(args: {
    range_start: string;
    name: string;
  }): Promise<{ id: number }> {
    const parsed = z
      .object({ range_start: z.string(), name: z.string().min(1).max(80) })
      .parse(args);
    const myId = await requireUserId();
    const { data, error } = await supabase
      .from("shopping_custom")
      .insert({
        user_id: myId,
        range_start: parsed.range_start,
        name: parsed.name,
        section: sectionFor(parsed.name),
      })
      .select("id")
      .single();
    if (error || !data) fail(error?.message ?? "Could not add the item.");
    return { id: (data as SupabaseRow)["id"] as number };
  },

  async removeCustomShoppingItem(args: { id: number }): Promise<{ ok: true }> {
    const { id } = z.object({ id: z.number().int().positive() }).parse(args);
    await requireUserId();
    const { error } = await supabase.from("shopping_custom").delete().eq("id", id);
    if (error) fail(error.message);
    return { ok: true };
  },

  async listPosts(args: { limit?: number }): Promise<{ posts: Post[] }> {
    const { limit = 50 } = z.object({ limit: z.number().int().positive().max(100).default(50) }).parse(args);
    const myId = await currentUserId();
    const { data, error } = await supabase
      .from("posts")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) fail(error.message);
    const rows = (data ?? []) as SupabaseRow[];
    const recipeIds = [...new Set(rows.map((p) => p["recipe_id"] as number | null).filter((x): x is number => x !== null))];
    const { data: recipes } = await supabase
      .from("recipes")
      .select("id, title")
      .in("id", recipeIds.length > 0 ? recipeIds : [0]);
    const titles = new Map(
      ((recipes ?? []) as SupabaseRow[]).map((r) => [r["id"] as number, r["title"] as string]),
    );
    const groupIds = [...new Set(rows.map((p) => p["group_id"] as number | null).filter((x): x is number => x !== null))];
    const groupNames = await groupNamesById(groupIds);
    const testerTitleMap = await testerTitles();
    return {
      posts: rows.map((p) => ({
        id: p["id"] as number,
        author_name: p["author_name"] as string,
        author_title: testerTitleMap.get(p["author_id"] as string) ?? null,
        author_key: p["author_id"] as string,
        mine: myId !== null && p["author_id"] === myId,
        body: p["body"] as string,
        recipe_id: p["recipe_id"] as number | null,
        recipe_title: p["recipe_id"] ? (titles.get(p["recipe_id"] as number) ?? null) : null,
        photo_url: photoUrl(p["photo_path"] as string | null),
        created_at: p["created_at"] as string,
        group_id: (p["group_id"] as number | null) ?? null,
        group_name: p["group_id"] ? (groupNames.get(p["group_id"] as number) ?? null) : null,
      })),
    };
  },

  async createPost(args: {
    body: string;
    recipe_id?: number | null;
    photo?: Photo;
    // Set to post on a group wall instead of the community table.
    // Requires membership; the group page only offers it when set up.
    group_id?: number | null;
  }): Promise<{ id: number }> {
    const parsed = z
      .object({
        body: z.string().min(1).max(1000),
        recipe_id: z.number().int().positive().nullable().default(null),
        photo: photoInput,
        group_id: z.number().int().positive().nullable().default(null),
      })
      .parse(args);
    const me = await ensureProfile();
    const photoPath = await uploadPhoto(parsed.photo, "posts");
    const insert: Record<string, unknown> = {
      author_id: me.id,
      author_name: me.display_name,
      body: parsed.body,
      recipe_id: parsed.recipe_id,
      photo_path: photoPath,
    };
    // Only send group_id when posting to a group: on a database without
    // migration 0006 the column does not exist and the insert would fail.
    if (parsed.group_id !== null) insert["group_id"] = parsed.group_id;
    const { data, error } = await supabase.from("posts").insert(insert).select("id").single();
    if (error || !data) {
      if (parsed.group_id !== null && isMissingTable(error)) fail(GROUP_SETUP_MESSAGE);
      fail(error?.message ?? "Could not publish the post.");
    }
    return { id: (data as SupabaseRow)["id"] as number };
  },

  async deletePost(args: { id: number }): Promise<{ ok: true }> {
    const { id } = z.object({ id: z.number().int().positive() }).parse(args);
    const myId = await requireUserId();
    const { data: row, error: readError } = await supabase
      .from("posts")
      .select("author_id")
      .eq("id", id)
      .single();
    if (readError || !row) fail("Post not found.");
    if ((row as SupabaseRow)["author_id"] !== myId) fail("You can only delete your own posts.");
    const { error } = await supabase.from("posts").delete().eq("id", id);
    if (error) fail(error.message);
    return { ok: true };
  },

  // ---------- follows (migration 0003) ----------
  // Reads fail gracefully (empty / not available) when the follows table
  // does not exist yet; writes throw the friendly setup message.

  async followUser(args: { user_id: string }): Promise<{ ok: true }> {
    const parsed = z.object({ user_id: z.string().uuid() }).parse(args);
    const me = await ensureProfile();
    if (parsed.user_id === me.id) fail("You can't follow yourself.");
    const { error } = await supabase
      .from("follows")
      .insert({ follower_id: me.id, following_id: parsed.user_id });
    if (error) {
      if (isMissingTable(error)) fail("Follows aren't set up yet — the database update still needs to run.");
      if (error.code === "23505") return { ok: true }; // already following
      fail(error.message);
    }
    return { ok: true };
  },

  async unfollowUser(args: { user_id: string }): Promise<{ ok: true }> {
    const parsed = z.object({ user_id: z.string().uuid() }).parse(args);
    const me = await ensureProfile();
    const { error } = await supabase
      .from("follows")
      .delete()
      .eq("follower_id", me.id)
      .eq("following_id", parsed.user_id);
    if (error) {
      if (isMissingTable(error)) fail("Follows aren't set up yet — the database update still needs to run.");
      fail(error.message);
    }
    return { ok: true };
  },

  async getFollowInfo(args: { user_id: string }): Promise<FollowInfo> {
    const parsed = z.object({ user_id: z.string().uuid() }).parse(args);
    const myId = await currentUserId();
    const [followers, followingCount, mine] = await Promise.all([
      supabase.from("follows").select("id", { count: "exact", head: true }).eq("following_id", parsed.user_id),
      supabase.from("follows").select("id", { count: "exact", head: true }).eq("follower_id", parsed.user_id),
      myId
        ? supabase.from("follows").select("id").eq("follower_id", myId).eq("following_id", parsed.user_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (followers.error || followingCount.error || mine.error) {
      return { following: false, followers: 0, following_count: 0, available: false };
    }
    return {
      following: mine.data !== null,
      followers: followers.count ?? 0,
      following_count: followingCount.count ?? 0,
      available: true,
    };
  },

  async getMyFollowCounts(): Promise<{ followers: number; following: number; available: boolean }> {
    const myId = await currentUserId();
    if (!myId) return { followers: 0, following: 0, available: false };
    const [followers, following] = await Promise.all([
      supabase.from("follows").select("id", { count: "exact", head: true }).eq("following_id", myId),
      supabase.from("follows").select("id", { count: "exact", head: true }).eq("follower_id", myId),
    ]);
    if (followers.error || following.error) return { followers: 0, following: 0, available: false };
    return { followers: followers.count ?? 0, following: following.count ?? 0, available: true };
  },

  // Public profile of any cook (SocialChef-style profile page).
  async getPublicProfile(args: { user_id: string }): Promise<{
    profile: Profile & { title: string | null; mine: boolean };
  } | null> {
    const parsed = z.object({ user_id: z.string().uuid() }).parse(args);
    const myId = await currentUserId();
    const { data, error } = await supabase
      .from("profiles")
      .select("display_name, location, bio, joined_date, avatar_path, cover_path")
      .eq("id", parsed.user_id)
      .maybeSingle();
    if (error || !data) return null;
    const p = data as SupabaseRow;
    const counts = await Promise.all([
      supabase.from("recipes").select("id", { count: "exact", head: true }).eq("owner_id", parsed.user_id),
      supabase.from("reviews").select("id", { count: "exact", head: true }).eq("author_id", parsed.user_id),
      supabase.from("posts").select("id", { count: "exact", head: true }).eq("author_id", parsed.user_id),
    ]);
    const titles = await testerTitles();
    return {
      profile: {
        key: parsed.user_id,
        display_name: p["display_name"] as string,
        location: (p["location"] as string) ?? "",
        bio: (p["bio"] as string) ?? "",
        joined_date: p["joined_date"] as string,
        avatar_url: photoUrl(p["avatar_path"] as string | null),
        cover_url: photoUrl(p["cover_path"] as string | null),
        recipe_count: counts[0].count ?? 0,
        review_count: counts[1].count ?? 0,
        planned_count: 0,
        post_count: counts[2].count ?? 0,
        title: titles.get(parsed.user_id) ?? null,
        mine: myId === parsed.user_id,
      },
    };
  },

  // A cook's activity posts for their profile tab.
  async listUserPosts(args: { user_id: string; limit?: number }): Promise<{ posts: Post[] }> {
    const parsed = z
      .object({ user_id: z.string().uuid(), limit: z.number().int().positive().max(100).default(50) })
      .parse(args);
    const { posts } = await api.listPosts({ limit: 100 });
    return { posts: posts.filter((p) => p.author_key === parsed.user_id).slice(0, parsed.limit) };
  },

  // Groups a cook belongs to that the viewer may see (RLS: public
  // groups for everyone, private ones only for fellow members).
  async listUserGroups(args: { user_id: string }): Promise<{ groups: Group[]; available: boolean }> {
    const parsed = z.object({ user_id: z.string().uuid() }).parse(args);
    const myId = await currentUserId();
    const { data: memberRows, error } = await supabase
      .from("group_members")
      .select("group_id, role")
      .eq("user_id", parsed.user_id);
    if (error) return { groups: [], available: false };
    const roles = new Map(
      ((memberRows ?? []) as SupabaseRow[]).map((r) => [r["group_id"] as number, r["role"] as "admin" | "member"]),
    );
    if (roles.size === 0) return { groups: [], available: true };
    const { data, error: groupError } = await supabase
      .from("groups")
      .select("*")
      .in("id", [...roles.keys()])
      .order("created_at", { ascending: false });
    if (groupError) return { groups: [], available: false };
    const rows = (data ?? []) as SupabaseRow[];
    const counts = await memberCounts(rows.map((r) => r["id"] as number));
    const mine = await myMemberships();
    return {
      groups: rows.map((r) => {
        const g = groupFromRow(r, myId, mine.get(r["id"] as number) ?? null);
        g.member_count = counts.get(g.id) ?? 0;
        return g;
      }),
      available: true,
    };
  },

  // Ids of the cooks I follow, plus whether the follows table exists.
  async listFollowingIds(): Promise<{ ids: string[]; available: boolean }> {
    const myId = await currentUserId();
    if (!myId) return { ids: [], available: false };
    const { data, error } = await supabase.from("follows").select("following_id").eq("follower_id", myId);
    if (error) return { ids: [], available: false };
    return { ids: ((data ?? []) as SupabaseRow[]).map((r) => r["following_id"] as string), available: true };
  },

  // Profiles of the cooks I follow — used to search followed members
  // first when adding people to a group.
  async listFollowedProfiles(): Promise<{ profiles: { id: string; display_name: string }[] }> {
    const { ids, available } = await api.listFollowingIds();
    if (!available || ids.length === 0) return { profiles: [] };
    const { data, error } = await supabase
      .from("profiles")
      .select("id, display_name")
      .in("id", ids)
      .order("display_name", { ascending: true });
    if (error) return { profiles: [] };
    return {
      profiles: ((data ?? []) as SupabaseRow[]).map((p) => ({
        id: p["id"] as string,
        display_name: p["display_name"] as string,
      })),
    };
  },

  // ---------- groups (migration 0006) ----------

  async listMyGroups(): Promise<{ groups: Group[]; available: boolean }> {
    const myId = await currentUserId();
    if (!myId) return { groups: [], available: false };
    const memberships = await myMemberships();
    if (memberships.size === 0) {
      // Could be no groups, or the tables are missing — check the table.
      const { error } = await supabase.from("groups").select("id").limit(1);
      if (error) return { groups: [], available: false };
      return { groups: [], available: true };
    }
    const { data, error } = await supabase
      .from("groups")
      .select("*")
      .in("id", [...memberships.keys()])
      .order("created_at", { ascending: false });
    if (error) return { groups: [], available: false };
    const rows = (data ?? []) as SupabaseRow[];
    const counts = await memberCounts(rows.map((r) => r["id"] as number));
    return {
      groups: rows.map((r) => {
        const g = groupFromRow(r, myId, memberships.get(r["id"] as number) ?? null);
        g.member_count = counts.get(g.id) ?? 0;
        return g;
      }),
      available: true,
    };
  },

  async listPublicGroups(): Promise<{ groups: Group[]; available: boolean }> {
    const myId = await currentUserId();
    const { data, error } = await supabase
      .from("groups")
      .select("*")
      .eq("privacy", "public")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return { groups: [], available: !isMissingTable(error) };
    const rows = (data ?? []) as SupabaseRow[];
    const memberships = await myMemberships();
    const counts = await memberCounts(rows.map((r) => r["id"] as number));
    return {
      groups: rows.map((r) => {
        const g = groupFromRow(r, myId, memberships.get(r["id"] as number) ?? null);
        g.member_count = counts.get(g.id) ?? 0;
        return g;
      }),
      available: true,
    };
  },

  async searchGroups(args: { query: string }): Promise<{ groups: Group[]; available: boolean }> {
    const q = z.object({ query: z.string().trim().min(1).max(100) }).parse(args).query;
    const myId = await currentUserId();
    const { data, error } = await supabase
      .from("groups")
      .select("*")
      .eq("privacy", "public")
      .ilike("name", `%${q}%`)
      .order("name", { ascending: true })
      .limit(20);
    if (error) return { groups: [], available: false };
    const rows = (data ?? []) as SupabaseRow[];
    const memberships = await myMemberships();
    const counts = await memberCounts(rows.map((r) => r["id"] as number));
    return {
      groups: rows.map((r) => {
        const g = groupFromRow(r, myId, memberships.get(r["id"] as number) ?? null);
        g.member_count = counts.get(g.id) ?? 0;
        return g;
      }),
      available: true,
    };
  },

  async createGroup(args: {
    name: string;
    bio?: string;
    privacy: "private" | "public";
    invite_mode: "all" | "admins";
    edit_mode: "all" | "admins";
    avatar?: Photo;
    cover?: Photo;
  }): Promise<{ id: number }> {
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(80),
        bio: z.string().trim().max(500).default(""),
        privacy: z.enum(["private", "public"]),
        invite_mode: z.enum(["all", "admins"]),
        edit_mode: z.enum(["all", "admins"]),
        avatar: photoInput,
        cover: photoInput,
      })
      .parse(args);
    const me = await ensureProfile();
    const avatarPath = await uploadPhoto(parsed.avatar, "groups");
    const coverPath = await uploadPhoto(parsed.cover, "group-covers");
    let { data, error } = await supabase
      .from("groups")
      .insert({
        name: parsed.name,
        bio: parsed.bio,
        avatar_path: avatarPath,
        cover_path: coverPath,
        created_by: me.id,
        privacy: parsed.privacy,
        invite_mode: parsed.invite_mode,
        edit_mode: parsed.edit_mode,
      })
      .select("id")
      .single();
    if (error && isMissingTable(error)) {
      // Simplified live schema (pre-migration 0009): basic columns only.
      const retry = await supabase
        .from("groups")
        .insert({ name: parsed.name, description: parsed.bio, owner_id: me.id })
        .select("id")
        .single();
      data = retry.data;
      error = retry.error;
    }
    if (error || !data) fail(error?.message ?? "Could not create the group.");
    const groupId = (data as SupabaseRow)["id"] as number;
    // The creator is the group's first admin.
    const { error: memberError } = await supabase
      .from("group_members")
      .insert({ group_id: groupId, user_id: me.id, role: "admin" });
    if (memberError) fail(memberError.message);
    return { id: groupId };
  },

  async getGroup(args: { id: number }): Promise<{
    group: Group;
    members: GroupMember[];
  } | null> {
    const { id } = z.object({ id: z.number().int().positive() }).parse(args);
    const myId = await currentUserId();
    const { data, error } = await supabase.from("groups").select("*").eq("id", id).single();
    if (error || !data) return null;
    const row = data as SupabaseRow;
    const { data: memberRows, error: memberError } = await supabase
      .from("group_members")
      .select("user_id, role, joined_at, profiles(display_name)")
      .eq("group_id", id)
      .order("joined_at", { ascending: true });
    const members: GroupMember[] = memberError
      ? []
      : ((memberRows ?? []) as SupabaseRow[]).map((m) => ({
          user_id: m["user_id"] as string,
          display_name: ((m["profiles"] as SupabaseRow | null)?.["display_name"] as string) ?? "Unknown cook",
          role: m["role"] as "admin" | "member",
          joined_at: m["joined_at"] as string,
        }));
    const myRole = members.find((m) => m.user_id === myId)?.role ?? null;
    const group = groupFromRow(row, myId, myRole);
    group.member_count = members.length;
    return { group, members };
  },

  async updateGroup(args: {
    id: number;
    name?: string;
    bio?: string;
    privacy?: "private" | "public";
    invite_mode?: "all" | "admins";
    edit_mode?: "all" | "admins";
    avatar?: Photo;
    cover?: Photo;
  }): Promise<{ ok: true }> {
    const parsed = z
      .object({
        id: z.number().int().positive(),
        name: z.string().trim().min(1).max(80).optional(),
        bio: z.string().trim().max(500).optional(),
        privacy: z.enum(["private", "public"]).optional(),
        invite_mode: z.enum(["all", "admins"]).optional(),
        edit_mode: z.enum(["all", "admins"]).optional(),
        avatar: photoInput,
        cover: photoInput,
      })
      .parse(args);
    const patch: Record<string, unknown> = {};
    if (parsed.name !== undefined) patch["name"] = parsed.name;
    if (parsed.bio !== undefined) patch["bio"] = parsed.bio;
    if (parsed.privacy !== undefined) patch["privacy"] = parsed.privacy;
    if (parsed.invite_mode !== undefined) patch["invite_mode"] = parsed.invite_mode;
    if (parsed.edit_mode !== undefined) patch["edit_mode"] = parsed.edit_mode;
    const avatarPath = await uploadPhoto(parsed.avatar, "groups");
    if (avatarPath) patch["avatar_path"] = avatarPath;
    const coverPath = await uploadPhoto(parsed.cover, "group-covers");
    if (coverPath) patch["cover_path"] = coverPath;
    const { error } = await supabase.from("groups").update(patch).eq("id", parsed.id);
    if (error && isMissingTable(error)) {
      const basic: Record<string, unknown> = {};
      if (parsed.name !== undefined) basic["name"] = parsed.name;
      if (parsed.bio !== undefined) basic["description"] = parsed.bio;
      if (Object.keys(basic).length > 0) {
        const { error: retryError } = await supabase.from("groups").update(basic).eq("id", parsed.id);
        if (retryError) fail(retryError.message);
      }
      return { ok: true };
    }
    if (error) fail(error.message);
    return { ok: true };
  },

  async addGroupMember(args: { group_id: number; user_id: string }): Promise<{ ok: true }> {
    const parsed = z
      .object({ group_id: z.number().int().positive(), user_id: z.string().uuid() })
      .parse(args);
    const { error } = await supabase
      .from("group_members")
      .insert({ group_id: parsed.group_id, user_id: parsed.user_id, role: "member" });
    if (error) {
      if (isMissingTable(error)) fail(GROUP_SETUP_MESSAGE);
      if (error.code === "23505") return { ok: true }; // already a member
      fail(error.message);
    }
    return { ok: true };
  },

  async removeGroupMember(args: { group_id: number; user_id: string }): Promise<{ ok: true }> {
    const parsed = z
      .object({ group_id: z.number().int().positive(), user_id: z.string().uuid() })
      .parse(args);
    const { error } = await supabase
      .from("group_members")
      .delete()
      .eq("group_id", parsed.group_id)
      .eq("user_id", parsed.user_id);
    if (error) fail(error.message);
    return { ok: true };
  },

  async setGroupMemberRole(args: {
    group_id: number;
    user_id: string;
    role: "admin" | "member";
  }): Promise<{ ok: true }> {
    const parsed = z
      .object({
        group_id: z.number().int().positive(),
        user_id: z.string().uuid(),
        role: z.enum(["admin", "member"]),
      })
      .parse(args);
    const { error } = await supabase
      .from("group_members")
      .update({ role: parsed.role })
      .eq("group_id", parsed.group_id)
      .eq("user_id", parsed.user_id);
    if (error) fail(error.message);
    return { ok: true };
  },

  async leaveGroup(args: { group_id: number }): Promise<{ ok: true }> {
    const parsed = z.object({ group_id: z.number().int().positive() }).parse(args);
    const myId = await requireUserId();
    return api.removeGroupMember({ group_id: parsed.group_id, user_id: myId });
  },

  // Group wall: posts in this group, newest first.
  async listGroupPosts(args: { group_id: number; limit?: number }): Promise<{ posts: Post[] }> {
    const parsed = z
      .object({ group_id: z.number().int().positive(), limit: z.number().int().positive().max(100).default(50) })
      .parse(args);
    const myId = await currentUserId();
    const { data, error } = await supabase
      .from("posts")
      .select("*")
      .eq("group_id", parsed.group_id)
      .order("created_at", { ascending: false })
      .limit(parsed.limit);
    if (error) return { posts: [] };
    const rows = (data ?? []) as SupabaseRow[];
    const recipeIds = [...new Set(rows.map((p) => p["recipe_id"] as number | null).filter((x): x is number => x !== null))];
    const { data: recipes } = await supabase
      .from("recipes")
      .select("id, title")
      .in("id", recipeIds.length > 0 ? recipeIds : [0]);
    const titles = new Map(
      ((recipes ?? []) as SupabaseRow[]).map((r) => [r["id"] as number, r["title"] as string]),
    );
    const testerTitleMap = await testerTitles();
    return {
      posts: rows.map((p) => ({
        id: p["id"] as number,
        author_name: p["author_name"] as string,
        author_title: testerTitleMap.get(p["author_id"] as string) ?? null,
        author_key: p["author_id"] as string,
        mine: myId !== null && p["author_id"] === myId,
        body: p["body"] as string,
        recipe_id: p["recipe_id"] as number | null,
        recipe_title: p["recipe_id"] ? (titles.get(p["recipe_id"] as number) ?? null) : null,
        photo_url: photoUrl(p["photo_path"] as string | null),
        created_at: p["created_at"] as string,
        group_id: (p["group_id"] as number | null) ?? null,
        group_name: null,
      })),
    };
  },

  // Home wall: posts/recipes from cooks I follow, plus posts from the
  // groups I'm in (and my own posts). "everyone" is the current
  // community table — the most recent of everything.
  async listFeedPosts(args: { mode: "following" | "everyone"; limit?: number }): Promise<{
    posts: Post[];
    available: boolean;
  }> {
    const parsed = z
      .object({ mode: z.enum(["following", "everyone"]), limit: z.number().int().positive().max(100).default(50) })
      .parse(args);
    if (parsed.mode === "everyone") {
      const { posts } = await api.listPosts({ limit: parsed.limit });
      return { posts, available: true };
    }
    const myId = await currentUserId();
    const { ids: followingIds, available } = await api.listFollowingIds();
    const memberships = await myMemberships();
    const groupIds = [...memberships.keys()];
    if (myId === null) return { posts: [], available };
    const authors = [...new Set([...followingIds, myId])];
    const authorQuery = supabase
      .from("posts")
      .select("*")
      .in("author_id", authors)
      .order("created_at", { ascending: false })
      .limit(parsed.limit);
    const groupQuery =
      groupIds.length > 0
        ? supabase
            .from("posts")
            .select("*")
            .in("group_id", groupIds)
            .order("created_at", { ascending: false })
            .limit(parsed.limit)
        : null;
    const results = await Promise.all([authorQuery, ...(groupQuery ? [groupQuery] : [])]);
    const byId = new Map<number, SupabaseRow>();
    for (const r of results) {
      if (r.error) {
        // The posts table predates group_id: a missing column must not
        // break the feed — fall back to the plain community list.
        if (isMissingTable(r.error)) {
          const { posts } = await api.listPosts({ limit: parsed.limit });
          return { posts, available: false };
        }
        continue;
      }
      for (const row of (r.data as SupabaseRow[] | null) ?? []) byId.set(row["id"] as number, row);
    }
    const rows = [...byId.values()].sort((a, b) =>
      String(b["created_at"]).localeCompare(String(a["created_at"])),
    ).slice(0, parsed.limit);
    const recipeIds = [...new Set(rows.map((p) => p["recipe_id"] as number | null).filter((x): x is number => x !== null))];
    const { data: recipes } = await supabase
      .from("recipes")
      .select("id, title")
      .in("id", recipeIds.length > 0 ? recipeIds : [0]);
    const titles = new Map(
      ((recipes ?? []) as SupabaseRow[]).map((r) => [r["id"] as number, r["title"] as string]),
    );
    const gids = [...new Set(rows.map((p) => p["group_id"] as number | null).filter((x): x is number => x !== null))];
    const groupNames = await groupNamesById(gids);
    const testerTitleMap = await testerTitles();
    return {
      posts: rows.map((p) => ({
        id: p["id"] as number,
        author_name: p["author_name"] as string,
        author_title: testerTitleMap.get(p["author_id"] as string) ?? null,
        author_key: p["author_id"] as string,
        mine: myId !== null && p["author_id"] === myId,
        body: p["body"] as string,
        recipe_id: p["recipe_id"] as number | null,
        recipe_title: p["recipe_id"] ? (titles.get(p["recipe_id"] as number) ?? null) : null,
        photo_url: photoUrl(p["photo_path"] as string | null),
        created_at: p["created_at"] as string,
        group_id: (p["group_id"] as number | null) ?? null,
        group_name: p["group_id"] ? (groupNames.get(p["group_id"] as number) ?? null) : null,
      })),
      available,
    };
  },

  // ---------- shared menus & shared shopping lists ----------

  // Share a menu with a group. The shopping list travels with it
  // automatically (include_shopping, on by default): the sharer's
  // computed list for that scope is snapshotted into group_list_items,
  // each item carrying the recipe and meal it is for.
  async shareMenuWithGroup(args: {
    group_id: number;
    scope: "meal" | "day" | "week" | "month" | "all";
    scope_start?: string | null;
    scope_end?: string | null;
    plan_id?: number | null;
    include_shopping?: boolean;
  }): Promise<{ share_id: number; item_count: number }> {
    const parsed = z
      .object({
        group_id: z.number().int().positive(),
        scope: z.enum(["meal", "day", "week", "month", "all"]),
        scope_start: z.string().nullable().default(null),
        scope_end: z.string().nullable().default(null),
        plan_id: z.number().int().positive().nullable().default(null),
        include_shopping: z.boolean().default(true),
      })
      .parse(args);
    const me = await ensureProfile();
    let { data, error } = await supabase
      .from("group_shares")
      .insert({
        group_id: parsed.group_id,
        shared_by: me.id,
        scope: parsed.scope,
        scope_start: parsed.scope_start,
        scope_end: parsed.scope_end,
        plan_id: parsed.plan_id,
        include_shopping: parsed.include_shopping,
      })
      .select("id")
      .single();
    if (error && isMissingTable(error)) {
      const retry = await supabase
        .from("group_shares")
        .insert({ group_id: parsed.group_id, shared_by: me.id, note: `Shared menu (${parsed.scope})` })
        .select("id")
        .single();
      data = retry.data;
      error = retry.error;
    }
    if (error || !data) fail(error?.message ?? "Could not share the menu.");
    const shareId = (data as SupabaseRow)["id"] as number;
    let itemCount = 0;
    if (parsed.include_shopping) {
      const from = parsed.scope_start ?? "2000-01-01";
      const to = parsed.scope_end ?? "2100-01-01";
      const items = await buildShareItems({ from, to, plan_id: parsed.plan_id });
      if (items.length > 0) {
        let { error: itemError } = await supabase.from("group_list_items").insert(
          items.map((item) => ({
            group_id: parsed.group_id,
            share_id: shareId,
            name: item.name,
            detail: item.detail,
            section: item.section,
            est_price: item.est_price,
            recipe_title: item.recipe_title,
            meal_label: item.meal_label,
            plan_date: item.plan_date,
            added_by: me.id,
          })),
        );
        if (itemError && isMissingTable(itemError)) {
          const retry = await supabase.from("group_list_items").insert(
            items.map((item) => ({
              group_id: parsed.group_id,
              title: item.name,
              detail: [item.detail, item.recipe_title, item.meal_label].filter(Boolean).join(" · "),
              added_by: me.id,
            })),
          );
          itemError = retry.error;
        }
        if (itemError) fail(itemError.message);
        itemCount = items.length;
      }
    }
    return { share_id: shareId, item_count: itemCount };
  },

  async listGroupShares(args: { group_id: number }): Promise<{ shares: GroupShare[] }> {
    const parsed = z.object({ group_id: z.number().int().positive() }).parse(args);
    let { data, error } = await supabase
      .from("group_shares")
      .select("id, group_id, shared_by, scope, scope_start, scope_end, include_shopping, created_at, profiles(display_name)")
      .eq("group_id", parsed.group_id)
      .order("created_at", { ascending: false });
    if (error && isMissingTable(error)) {
      const retry = await supabase
        .from("group_shares")
        .select("id, group_id, shared_by, note, created_at, profiles(display_name)")
        .eq("group_id", parsed.group_id)
        .order("created_at", { ascending: false });
      data = retry.data as typeof data;
      error = retry.error;
    }
    if (error) return { shares: [] };
    return {
      shares: ((data ?? []) as SupabaseRow[]).map((s) => ({
        id: s["id"] as number,
        group_id: s["group_id"] as number,
        shared_by: s["shared_by"] as string,
        sharer_name: ((s["profiles"] as SupabaseRow | null)?.["display_name"] as string) ?? "A cook",
        scope: (s["scope"] as GroupShare["scope"]) ?? "all",
        scope_start: (s["scope_start"] as string | null) ?? null,
        scope_end: (s["scope_end"] as string | null) ?? null,
        include_shopping: (s["include_shopping"] as boolean) ?? true,
        created_at: s["created_at"] as string,
      })),
    };
  },

  async listGroupListItems(args: { group_id: number; share_id?: number | null }): Promise<{ items: GroupListItem[] }> {
    const parsed = z
      .object({ group_id: z.number().int().positive(), share_id: z.number().int().positive().nullable().default(null) })
      .parse(args);
    let query = supabase
      .from("group_list_items")
      .select("*")
      .eq("group_id", parsed.group_id)
      .order("section", { ascending: true })
      .order("created_at", { ascending: true });
    if (parsed.share_id !== null) query = query.eq("share_id", parsed.share_id);
    let { data, error } = await query;
    if (error && isMissingTable(error)) {
      const retry = await supabase
        .from("group_list_items")
        .select("*")
        .eq("group_id", parsed.group_id)
        .order("created_at", { ascending: true });
      data = retry.data;
      error = retry.error;
    }
    if (error) return { items: [] };
    const rows = (data ?? []) as SupabaseRow[];
    const checkerIds = [...new Set(rows.map((r) => r["checked_by"] as string | null).filter((x): x is string => x !== null))];
    const names = new Map<string, string>();
    if (checkerIds.length > 0) {
      const { data: profiles } = await supabase.from("profiles").select("id, display_name").in("id", checkerIds);
      for (const p of (profiles ?? []) as SupabaseRow[]) names.set(p["id"] as string, p["display_name"] as string);
    }
    return {
      items: rows.map((r) => ({
        id: r["id"] as number,
        group_id: r["group_id"] as number,
        share_id: (r["share_id"] as number | null) ?? null,
        name: (r["name"] as string) ?? (r["title"] as string) ?? "Item",
        detail: (r["detail"] as string) ?? "",
        section: (r["section"] as string) ?? "Pantry",
        est_price: (r["est_price"] as number) ?? 0,
        recipe_title: (r["recipe_title"] as string | null) ?? null,
        meal_label: (r["meal_label"] as string | null) ?? null,
        plan_date: (r["plan_date"] as string | null) ?? null,
        checked_by: (r["checked_by"] as string | null) ?? (r["done"] ? "done" : null),
        checked_by_name: r["checked_by"] ? (names.get(r["checked_by"] as string) ?? "Someone") : null,
        checked_at: (r["checked_at"] as string | null) ?? null,
        added_by: r["added_by"] as string,
        created_at: r["created_at"] as string,
      })),
    };
  },

  // Shared check-off: one person checking marks it bought for the whole
  // group, and the list shows who checked it.
  async toggleGroupListItem(args: { id: number; checked: boolean }): Promise<{ ok: true }> {
    const parsed = z.object({ id: z.number().int().positive(), checked: z.boolean() }).parse(args);
    const myId = await requireUserId();
    const { error } = await supabase
      .from("group_list_items")
      .update({
        checked_by: parsed.checked ? myId : null,
        checked_at: parsed.checked ? new Date().toISOString() : null,
      })
      .eq("id", parsed.id);
    if (error && isMissingTable(error)) {
      const { error: retryError } = await supabase
        .from("group_list_items")
        .update({ done: parsed.checked })
        .eq("id", parsed.id);
      if (retryError) fail(retryError.message);
      return { ok: true };
    }
    if (error) fail(error.message);
    return { ok: true };
  },

  async addGroupListItem(args: {
    group_id: number;
    share_id?: number | null;
    name: string;
    recipe_title?: string | null;
    meal_label?: string | null;
  }): Promise<{ id: number }> {
    const parsed = z
      .object({
        group_id: z.number().int().positive(),
        share_id: z.number().int().positive().nullable().default(null),
        name: z.string().trim().min(1).max(80),
        recipe_title: z.string().trim().max(120).nullable().default(null),
        meal_label: z.string().trim().max(40).nullable().default(null),
      })
      .parse(args);
    const me = await ensureProfile();
    let { data, error } = await supabase
      .from("group_list_items")
      .insert({
        group_id: parsed.group_id,
        share_id: parsed.share_id,
        name: parsed.name,
        detail: "Added by a member",
        section: sectionFor(parsed.name),
        est_price: priceFor(parsed.name),
        recipe_title: parsed.recipe_title,
        meal_label: parsed.meal_label,
        added_by: me.id,
      })
      .select("id")
      .single();
    if (error && isMissingTable(error)) {
      const retry = await supabase
        .from("group_list_items")
        .insert({ group_id: parsed.group_id, title: parsed.name, detail: "Added by a member", added_by: me.id })
        .select("id")
        .single();
      data = retry.data;
      error = retry.error;
    }
    if (error || !data) fail(error?.message ?? "Could not add the item.");
    return { id: (data as SupabaseRow)["id"] as number };
  },

  async removeGroupListItem(args: { id: number }): Promise<{ ok: true }> {
    const { id } = z.object({ id: z.number().int().positive() }).parse(args);
    await requireUserId();
    const { error } = await supabase.from("group_list_items").delete().eq("id", id);
    if (error) fail(error.message);
    return { ok: true };
  },

  // ---------- blog (migration 0010, Phase D) ----------

  async listBlogPosts(args: { limit?: number } = {}): Promise<{ posts: BlogPost[]; available: boolean }> {
    const { limit } = z.object({ limit: z.number().int().positive().max(200).default(100) }).parse(args);
    const myId = await currentUserId();
    const { data, error } = await supabase
      .from("blog_posts")
      .select("*")
      .eq("status", "published")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) {
      if (isMissingTable(error)) return { posts: [], available: false };
      fail(error.message);
    }
    const rows = (data ?? []) as SupabaseRow[];
    const [info, counts] = await Promise.all([
      blogAuthorInfo(),
      blogCommentCounts(rows.map((r) => r["id"] as number)),
    ]);
    return { posts: rows.map((r) => blogPostFromRow(r, myId, info, counts)), available: true };
  },

  async getBlogPost(args: { slug: string }): Promise<{
    post: BlogPost;
    comments: BlogComment[];
    related: BlogPost[];
    available: boolean;
  } | null> {
    const { slug } = z.object({ slug: z.string().min(1).max(120) }).parse(args);
    const myId = await currentUserId();
    const { data, error } = await supabase.from("blog_posts").select("*").eq("slug", slug).maybeSingle();
    if (error) {
      if (isMissingTable(error)) return null;
      fail(error.message);
    }
    if (!data) return null;
    const row = data as SupabaseRow;
    const [info, counts, commentRows, relatedRows] = await Promise.all([
      blogAuthorInfo(),
      blogCommentCounts([row["id"] as number]),
      supabase
        .from("blog_comments")
        .select("*")
        .eq("post_id", row["id"] as number)
        .order("created_at", { ascending: true }),
      supabase
        .from("blog_posts")
        .select("*")
        .eq("status", "published")
        .eq("category", row["category"] as string)
        .neq("id", row["id"] as number)
        .order("created_at", { ascending: false })
        .limit(3),
    ]);
    const related = ((relatedRows.data ?? []) as SupabaseRow[]).map((r) =>
      blogPostFromRow(r, myId, info, new Map()),
    );
    return {
      post: blogPostFromRow(row, myId, info, counts),
      comments: ((commentRows.data ?? []) as SupabaseRow[]).map((c) => ({
        id: c["id"] as number,
        post_id: c["post_id"] as number,
        author_key: c["author_id"] as string,
        author_name: info.names.get(c["author_id"] as string)?.name ?? "Unknown cook",
        author_avatar_url: info.names.get(c["author_id"] as string)?.avatar_url ?? null,
        author_title: info.titles.get(c["author_id"] as string) ?? null,
        mine: myId !== null && c["author_id"] === myId,
        body: c["body"] as string,
        created_at: c["created_at"] as string,
      })),
      related,
      available: true,
    };
  },

  // A cook's blog posts for profile tabs. Published only for other
  // cooks; your own tab also shows drafts (RLS enforces the same).
  async listUserBlogPosts(args: { user_id: string }): Promise<{ posts: BlogPost[]; available: boolean }> {
    const { user_id } = z.object({ user_id: z.string().uuid() }).parse(args);
    const myId = await currentUserId();
    let query = supabase
      .from("blog_posts")
      .select("*")
      .eq("author_id", user_id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (myId !== user_id) query = query.eq("status", "published");
    const { data, error } = await query;
    if (error) {
      if (isMissingTable(error)) return { posts: [], available: false };
      fail(error.message);
    }
    const rows = (data ?? []) as SupabaseRow[];
    const [info, counts] = await Promise.all([
      blogAuthorInfo(),
      blogCommentCounts(rows.map((r) => r["id"] as number)),
    ]);
    return { posts: rows.map((r) => blogPostFromRow(r, myId, info, counts)), available: true };
  },

  async createBlogPost(args: {
    title: string;
    excerpt?: string;
    body?: string;
    category?: BlogCategory;
    status?: "draft" | "published";
    cover?: Photo;
  }): Promise<{ id: number; slug: string }> {
    const parsed = blogPostInput.parse(args);
    if (parsed.status === "published" && !parsed.body.trim())
      fail("Write a little something first — a published post needs a body.");
    const me = await ensureProfile();
    const coverPath = await uploadPhoto(parsed.cover, "blog");
    const baseSlug = blogSlugFor(parsed.title);
    // Slug is unique; on a clash, try -2, -3, ... a few times.
    for (let attempt = 0; attempt < 8; attempt++) {
      const slug = attempt === 0 ? baseSlug : `${baseSlug}-${attempt + 1}`;
      const { data, error } = await supabase
        .from("blog_posts")
        .insert({
          author_id: me.id,
          title: parsed.title,
          slug,
          excerpt: parsed.excerpt,
          body: parsed.body,
          category: parsed.category,
          status: parsed.status,
          cover_path: coverPath,
        })
        .select("id, slug")
        .single();
      if (!error && data) {
        const row = data as SupabaseRow;
        return { id: row["id"] as number, slug: row["slug"] as string };
      }
      if (error && isMissingTable(error)) fail(BLOG_SETUP_MESSAGE);
      if (error?.code !== "23505") fail(error?.message ?? "Could not save the blog post.");
    }
    return fail("That title is taken a few times over — tweak it a little and try again.");
  },

  async updateBlogPost(args: {
    id: number;
    title: string;
    excerpt?: string;
    body?: string;
    category?: BlogCategory;
    status?: "draft" | "published";
    cover?: Photo;
    keep_cover?: boolean;
  }): Promise<{ id: number; slug: string }> {
    const { id, ...rest } = z.object({ id: z.number().int().positive() }).passthrough().parse(args) as {
      id: number;
    } & Record<string, unknown>;
    const parsed = blogPostInput.parse(rest);
    if (parsed.status === "published" && !parsed.body.trim())
      fail("Write a little something first — a published post needs a body.");
    const myId = await requireUserId();
    const { data: existing, error: readError } = await supabase
      .from("blog_posts")
      .select("id, slug, author_id, cover_path")
      .eq("id", id)
      .maybeSingle();
    if (readError) {
      if (isMissingTable(readError)) fail(BLOG_SETUP_MESSAGE);
      fail(readError.message);
    }
    if (!existing) fail("Blog post not found.");
    const row = existing as SupabaseRow;
    // The owner may moderate anyone's post; everyone else only their own.
    const { data: session } = await supabase.auth.getSession();
    const isOwner = session.session?.user.email === "jdkillion0975@gmail.com";
    if (row["author_id"] !== myId && !isOwner) fail("You can only edit your own blog posts.");
    const coverPath = parsed.cover
      ? await uploadPhoto(parsed.cover, "blog")
      : parsed.keep_cover
        ? (row["cover_path"] as string | null)
        : null;
    const { error } = await supabase
      .from("blog_posts")
      .update({
        title: parsed.title,
        excerpt: parsed.excerpt,
        body: parsed.body,
        category: parsed.category,
        status: parsed.status,
        cover_path: coverPath,
      })
      .eq("id", id);
    if (error) {
      if (isMissingTable(error)) fail(BLOG_SETUP_MESSAGE);
      fail(error.message);
    }
    return { id, slug: row["slug"] as string };
  },

  async deleteBlogPost(args: { id: number }): Promise<{ ok: true }> {
    const { id } = z.object({ id: z.number().int().positive() }).parse(args);
    await requireUserId();
    const { error } = await supabase.from("blog_posts").delete().eq("id", id);
    if (error) {
      if (isMissingTable(error)) fail(BLOG_SETUP_MESSAGE);
      fail(error.message);
    }
    return { ok: true };
  },

  async addBlogComment(args: { post_id: number; body: string }): Promise<{ id: number }> {
    const parsed = z
      .object({ post_id: z.number().int().positive(), body: z.string().trim().min(1).max(2000) })
      .parse(args);
    const me = await ensureProfile();
    const { data, error } = await supabase
      .from("blog_comments")
      .insert({ post_id: parsed.post_id, author_id: me.id, body: parsed.body })
      .select("id")
      .single();
    if (error || !data) {
      if (error && isMissingTable(error)) fail(BLOG_SETUP_MESSAGE);
      fail(error?.message ?? "Could not post the comment.");
    }
    return { id: (data as SupabaseRow)["id"] as number };
  },

  async deleteBlogComment(args: { id: number }): Promise<{ ok: true }> {
    const { id } = z.object({ id: z.number().int().positive() }).parse(args);
    await requireUserId();
    const { error } = await supabase.from("blog_comments").delete().eq("id", id);
    if (error) {
      if (isMissingTable(error)) fail(BLOG_SETUP_MESSAGE);
      fail(error.message);
    }
    return { ok: true };
  },

  async reportBlogPost(args: { post_id: number; reason: string; note?: string }): Promise<{ ok: true }> {
    const parsed = z
      .object({
        post_id: z.number().int().positive(),
        reason: z.enum(BLOG_REPORT_REASONS),
        note: z.string().trim().max(500).default(""),
      })
      .parse(args);
    const me = await ensureProfile();
    const { error } = await supabase.from("blog_reports").insert({
      post_id: parsed.post_id,
      reporter_id: me.id,
      reason: parsed.reason,
      note: parsed.note,
    });
    if (error) {
      if (isMissingTable(error)) fail(BLOG_SETUP_MESSAGE);
      fail(error.message);
    }
    return { ok: true };
  },

  async seedLibrary(): Promise<{ seeded: number; skipped: boolean }> {
    await ensureProfile();
    const { data: existing, error: checkError } = await supabase
      .from("recipes")
      .select("id")
      .eq("source", "themealdb")
      .limit(1);
    if (checkError) fail(checkError.message);
    if (existing && existing.length > 0) return { seeded: 0, skipped: true };

    // Same picks as the prototype: first N of each category filter, deduped.
    const plan: [string, number][] = [
      ["Chicken", 3], ["Beef", 3], ["Seafood", 3], ["Pasta", 3],
      ["Vegetarian", 3], ["Pork", 3], ["Dessert", 3],
    ];
    let seeded = 0;
    const seen = new Set<string>();
    for (const [category, count] of plan) {
      const res = await fetch(`${MEALDB}/filter.php?c=${encodeURIComponent(category)}`);
      if (!res.ok) continue;
      const data = (await res.json()) as { meals: { idMeal: string }[] | null };
      const meals = (data.meals ?? []).slice(0, count);
      for (const m of meals) {
        if (seen.has(m.idMeal)) continue;
        seen.add(m.idMeal);
        const detailRes = await fetch(`${MEALDB}/lookup.php?i=${m.idMeal}`);
        if (!detailRes.ok) continue;
        const detail = (await detailRes.json()) as { meals: Record<string, string | null>[] | null };
        const meal = detail.meals?.[0];
        if (!meal || !meal.strMeal) continue;
        const ingredients: Ingredient[] = [];
        for (let i = 1; i <= 20; i++) {
          const name = meal[`strIngredient${i}`];
          if (name && name.trim()) {
            ingredients.push({ name: name.trim(), measure: (meal[`strMeasure${i}`] ?? "").trim() });
          }
        }
        let imagePath: string | null = null;
        if (meal.strMealThumb) {
          try {
            const imgRes = await fetch(meal.strMealThumb);
            if (imgRes.ok) {
              const blob = await imgRes.blob();
              const { error: uploadError } = await supabase.storage
                .from("photos")
                .upload(`mealdb/${m.idMeal}.jpg`, blob, { contentType: "image/jpeg", upsert: true });
              if (!uploadError) imagePath = `mealdb/${m.idMeal}.jpg`;
            }
          } catch {
            imagePath = null;
          }
        }
        const { error } = await supabase.from("recipes").insert({
          title: meal.strMeal,
          description: `${meal.strArea ?? ""} ${meal.strCategory ?? category} recipe from TheMealDB community database.`.trim(),
          category: meal.strCategory ?? category,
          area: meal.strArea ?? "",
          servings: 4,
          time_minutes: null,
          image_path: imagePath,
          source: "themealdb",
          source_url: `https://www.themealdb.com/meal/${m.idMeal}`,
          owner_id: COMMUNITY_ID,
          ingredients,
          instructions: (meal.strInstructions ?? "").trim(),
          themealdb_id: m.idMeal,
        });
        if (!error) seeded += 1;
      }
    }
    return { seeded, skipped: false };
  },
};
