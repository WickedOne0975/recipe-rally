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
  author_title: string | null;
  avg_rating: number | null;
  review_count: number;
  mine: boolean;
  created_at: string;
  // Diet tags computed from the ingredient list (see src/lib/diet.ts):
  // keto = no obvious high-carb ingredient, gluten_free = no obvious
  // source of gluten. A starting filter, not a medical guarantee.
  keto: boolean;
  gluten_free: boolean;
};

export type RecipeDetail = {
  recipe: RecipeCard & {
    description: string;
    source_url: string | null;
    ingredients: Ingredient[];
    instructions: string;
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

async function authorNames(): Promise<Map<string, string>> {
  const { data, error } = await supabase.from("profiles").select("id, display_name");
  if (error) fail(error.message);
  return new Map((data as SupabaseRow[]).map((p) => [p["id"] as string, p["display_name"] as string]));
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

async function toCard(
  row: SupabaseRow,
  authorName: string,
  authorTitle: string | null,
  myId: string | null,
  ratings: Map<number, { sum: number; count: number }>,
): Promise<RecipeCard> {
  const r = ratings.get(row["id"] as number);
  const avg = r && r.count > 0 ? Math.round((r.sum / r.count) * 10) / 10 : null;
  const tags = dietTagsForIngredients((row["ingredients"] as Ingredient[]) ?? []);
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
    author_title: authorTitle,
    avg_rating: avg,
    review_count: r?.count ?? 0,
    mine: myId !== null && row["owner_id"] === myId,
    created_at: row["created_at"] as string,
    keto: tags.keto,
    gluten_free: tags.glutenFree,
  };
}

async function ratingsFor(recipeIds: number[]): Promise<Map<number, { sum: number; count: number }>> {
  const map = new Map<number, { sum: number; count: number }>();
  if (recipeIds.length === 0) return map;
  const { data, error } = await supabase
    .from("reviews")
    .select("recipe_id, rating")
    .in("recipe_id", recipeIds);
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

const ingredientInput = z.object({
  name: z.string().min(1),
  measure: z.string().default(""),
});

// ---------- the API: one method per prototype server action ----------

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

  async listRecipes(args: { query?: string; category?: string; diets?: ("keto" | "gluten-free")[] }): Promise<{
    recipes: RecipeCard[];
    categories: string[];
  }> {
    const { query = "", category = "All", diets = [] } = args;
    const myId = await currentUserId();
    const { data, error } = await supabase
      .from("recipes")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) fail(error.message);
    const rows = (data ?? []) as SupabaseRow[];
    const names = await authorNames();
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
          names.get(row["owner_id"] as string) ?? "Unknown cook",
          testerTitleMap.get(row["owner_id"] as string) ?? null,
          myId,
          ratings,
        ),
      );
    }
    cards.sort((a, b) => (b.avg_rating ?? 0) - (a.avg_rating ?? 0) || b.id - a.id);
    return { recipes: cards, categories };
  },

  async getRecipe(args: { id: number }): Promise<RecipeDetail> {
    const { id } = z.object({ id: z.number().int().positive() }).parse(args);
    const myId = await currentUserId();
    const { data, error } = await supabase.from("recipes").select("*").eq("id", id).single();
    if (error || !data) fail("Recipe not found.");
    const row = data as SupabaseRow;
    const names = await authorNames();
    const testerTitleMap = await testerTitles();
    const ratings = await ratingsFor([id]);
    const card = await toCard(
      row,
      names.get(row["owner_id"] as string) ?? "Unknown cook",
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
      })
      .parse(args);
    const me = await ensureProfile();
    const imagePath = await uploadPhoto(parsed.photo, "recipes");
    const { data, error } = await supabase
      .from("recipes")
      .insert({
        title: parsed.title,
        description: parsed.description,
        category: parsed.category,
        area: parsed.area,
        servings: parsed.servings,
        time_minutes: parsed.time_minutes,
        image_path: imagePath,
        source: "user",
        owner_id: me.id,
        ingredients: parsed.ingredients,
        instructions: parsed.instructions,
      })
      .select("id")
      .single();
    if (error || !data) fail(error?.message ?? "Could not save the recipe.");
    return { id: (data as SupabaseRow)["id"] as number };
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
    const { error } = await supabase.from("recipes").update(patch).eq("id", parsed.id);
    if (error) fail(error.message);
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
      .select("user_id, title, granted_at, email, google_added_at, optin_email_sent_at, opted_in_at, profiles(display_name)")
      .order("granted_at", { ascending: false });
    if (error) fail(error.message);
    const testers: Tester[] = ((data ?? []) as SupabaseRow[]).map((t) => ({
      user_id: t["user_id"] as string,
      display_name: ((t["profiles"] as SupabaseRow | null)?.["display_name"] as string) ?? "Unknown cook",
      title: (t["title"] as string | null) ?? null,
      granted_at: t["granted_at"] as string,
      email: (t["email"] as string | null) ?? null,
      google_added_at: (t["google_added_at"] as string | null) ?? null,
      optin_email_sent_at: (t["optin_email_sent_at"] as string | null) ?? null,
      opted_in_at: (t["opted_in_at"] as string | null) ?? null,
    }));
    return { testers };
  },

  // Owner records a tester's email (used for the Google list and the
  // opt-in email). Empty string clears it.
  async setTesterEmail(args: { user_id: string; email: string }): Promise<{ ok: true }> {
    const parsed = z.object({ user_id: z.string().uuid(), email: z.string().trim().max(200) }).parse(args);
    const { error } = await supabase
      .from("tester_profiles")
      .update({ email: parsed.email || null })
      .eq("user_id", parsed.user_id);
    if (error) fail(error.message);
    return { ok: true };
  },

  // Owner marks a tester as added to the Google Play closed-test list.
  // Google's API only accepts Google Groups for testers, so the site
  // cannot add an individual email itself — the owner adds them in Play
  // Console and taps this to record it.
  async markTesterGoogleAdded(args: { user_id: string }): Promise<{ ok: true }> {
    const parsed = z.object({ user_id: z.string().uuid() }).parse(args);
    const { error } = await supabase
      .from("tester_profiles")
      .update({ google_added_at: new Date().toISOString() })
      .eq("user_id", parsed.user_id);
    if (error) fail(error.message);
    return { ok: true };
  },

  // Owner marks the opt-in email as sent to a tester.
  async markTesterEmailSent(args: { user_id: string }): Promise<{ ok: true }> {
    const parsed = z.object({ user_id: z.string().uuid() }).parse(args);
    const { error } = await supabase
      .from("tester_profiles")
      .update({ optin_email_sent_at: new Date().toISOString() })
      .eq("user_id", parsed.user_id);
    if (error) fail(error.message);
    return { ok: true };
  },

  // Owner marks a tester as opted in on Google Play (or clears it).
  async markTesterOptedIn(args: { user_id: string; opted_in: boolean }): Promise<{ ok: true }> {
    const parsed = z.object({ user_id: z.string().uuid(), opted_in: z.boolean() }).parse(args);
    const { error } = await supabase
      .from("tester_profiles")
      .update({ opted_in_at: parsed.opted_in ? new Date().toISOString() : null })
      .eq("user_id", parsed.user_id);
    if (error) fail(error.message);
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
    const { error: grantError } = await supabase
      .from("tester_profiles")
      .insert({ user_id: parsed.user_id, email: reqEmail || null });
    if (grantError) fail(grantError.message);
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
      })),
    };
  },

  async createPost(args: {
    body: string;
    recipe_id?: number | null;
    photo?: Photo;
  }): Promise<{ id: number }> {
    const parsed = z
      .object({
        body: z.string().min(1).max(1000),
        recipe_id: z.number().int().positive().nullable().default(null),
        photo: photoInput,
      })
      .parse(args);
    const me = await ensureProfile();
    const photoPath = await uploadPhoto(parsed.photo, "posts");
    const { data, error } = await supabase
      .from("posts")
      .insert({
        author_id: me.id,
        author_name: me.display_name,
        body: parsed.body,
        recipe_id: parsed.recipe_id,
        photo_path: photoPath,
      })
      .select("id")
      .single();
    if (error || !data) fail(error?.message ?? "Could not publish the post.");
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
