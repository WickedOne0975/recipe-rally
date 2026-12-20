// Page metadata (title, description, Open Graph + Twitter cards) for the
// open web. The SPA updates these on every navigation (see src/App.tsx);
// the build-time prerender (scripts/prerender.mjs) writes the same values
// into the static HTML so crawlers and link previews see them before any
// script runs.

export const SITE_URL = "https://reciperally.com";
export const DEFAULT_OG_IMAGE = `${SITE_URL}/rally-celebration.png`;
export const DEFAULT_TITLE = "Recipe Rally — Share recipes, plan meals & build shopping lists";
export const DEFAULT_DESCRIPTION =
  "Recipe Rally — share recipes, plan meals and build shopping lists automatically. Free to join.";

export type PageMeta = {
  title: string;
  description: string;
  image?: string;
  url?: string;
  /** "website" for tabs, "article" for recipes/groups. */
  type?: "website" | "article";
};

function upsertMeta(selector: string, create: () => HTMLMetaElement, content: string): void {
  let el = document.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function metaByName(name: string): HTMLMetaElement {
  const el = document.createElement("meta");
  el.setAttribute("name", name);
  return el;
}

function metaByProperty(property: string): HTMLMetaElement {
  const el = document.createElement("meta");
  el.setAttribute("property", property);
  return el;
}

/** Set <title> + description + Open Graph + Twitter card tags for the current page. */
export function setPageMeta(meta: PageMeta): void {
  const image = meta.image ?? DEFAULT_OG_IMAGE;
  const url = meta.url ?? `${SITE_URL}/`;
  const type = meta.type ?? "website";
  document.title = meta.title;
  upsertMeta('meta[name="description"]', () => metaByName("description"), meta.description);
  upsertMeta('meta[property="og:type"]', () => metaByProperty("og:type"), type);
  upsertMeta('meta[property="og:site_name"]', () => metaByProperty("og:site_name"), "Recipe Rally");
  upsertMeta('meta[property="og:title"]', () => metaByProperty("og:title"), meta.title);
  upsertMeta('meta[property="og:description"]', () => metaByProperty("og:description"), meta.description);
  upsertMeta('meta[property="og:image"]', () => metaByProperty("og:image"), image);
  upsertMeta('meta[property="og:url"]', () => metaByProperty("og:url"), url);
  upsertMeta('meta[name="twitter:card"]', () => metaByName("twitter:card"), "summary_large_image");
  upsertMeta('meta[name="twitter:title"]', () => metaByName("twitter:title"), meta.title);
  upsertMeta('meta[name="twitter:description"]', () => metaByName("twitter:description"), meta.description);
  upsertMeta('meta[name="twitter:image"]', () => metaByName("twitter:image"), image);
}

/** Clean a recipe description: the Wikibooks import left "| Category |
 *  Cuisine" table markup at the front of ~1,200 descriptions, so the
 *  one-line description used to start with a stray "|". Split on pipes,
 *  drop empty segments, rejoin — never a leading or doubled separator.
 *  Mirrors cleanDescription() in scripts/prerender.mjs — keep the two in sync. */
export function cleanDescription(raw: string | null | undefined): string {
  return String(raw ?? "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean)
    .join(" | ");
}

export type RecipeDescriptionInput = {
  title: string;
  description?: string | null;
  category?: string | null;
  area?: string | null;
};

/** One-line description for a recipe page: a plain sentence first, then
 *  the cleaned description (or category/area info when there is none).
 *  Mirrors recipeDescription() in scripts/prerender.mjs — keep the two in sync. */
export function recipeDescription(recipe: RecipeDescriptionInput): string {
  const lead = `Try this ${recipe.title} recipe on Recipe Rally.`;
  const cleaned = cleanDescription(recipe.description);
  if (cleaned) {
    const text = `${lead} ${cleaned}`;
    return text.length > 160 ? `${text.slice(0, 159).trimEnd()}…` : text;
  }
  const kind = [recipe.category, recipe.area ? `${recipe.area} cuisine` : ""]
    .filter(Boolean)
    .join(" — ");
  return kind ? `${lead} A ${kind} recipe.` : lead;
}

/** Titles + descriptions for the tab pages (paths in src/App.tsx viewToPath). */
export const PAGE_META: Record<string, PageMeta> = {
  home: {
    title: "Recipe Rally — Cook, Share, Rally",
    description:
      "The social kitchen for home cooks: share recipes, follow cooks you love, plan menus and build shopping lists together. Free to join.",
    url: `${SITE_URL}/`,
  },
  discover: {
    title: "Discover recipes | Recipe Rally",
    description:
      "Browse thousands of recipes shared by home cooks — search, filter by keto or gluten-free, and save the ones you love.",
    url: `${SITE_URL}/discover`,
  },
  planner: {
    title: "Meal planner | Recipe Rally",
    description: "Plan breakfast, lunch, dinner and more — your shopping list builds itself from your plan.",
    url: `${SITE_URL}/planner`,
  },
  shopping: {
    title: "Shopping list | Recipe Rally",
    description: "Your shopping list, built automatically from your meal plan, with cost estimates and aisle sections.",
    url: `${SITE_URL}/shopping`,
  },
  feed: {
    title: "Community | Recipe Rally",
    description:
      "See what fellow cooks are sharing — recipes, photos and kitchen wins from the Recipe Rally community.",
    url: `${SITE_URL}/community`,
  },
  blog: {
    title: "Blog | Recipe Rally",
    description:
      "Kitchen stories, family recipes and cooking tips from Recipe Rally cooks. Anyone can read — members can write.",
    url: `${SITE_URL}/blog`,
  },
  blogPost: {
    title: "Blog post | Recipe Rally",
    description: "A kitchen story from a Recipe Rally cook.",
  },
  blogForm: {
    title: "Write a blog post | Recipe Rally",
    description: "Share a kitchen story with the Recipe Rally community.",
    url: `${SITE_URL}/blog/new`,
  },
  groups: {
    title: "Groups | Recipe Rally",
    description:
      "Cook together: family, roommates and potluck crews sharing menus and shopping lists in one place.",
    url: `${SITE_URL}/groups`,
  },
  profile: {
    title: "My profile | Recipe Rally",
    description: "Your recipes, reviews and tester tools on Recipe Rally.",
    url: `${SITE_URL}/profile`,
  },
  testers: {
    title: "Testers | Recipe Rally",
    description: "Help test Recipe Rally — try new builds first, report bugs and shape the app.",
    url: `${SITE_URL}/testers`,
  },
  auth: {
    title: "Sign in | Recipe Rally",
    description: "Sign in to Recipe Rally to add recipes, plan meals and build shopping lists.",
    url: `${SITE_URL}/signin`,
  },
  form: {
    title: "Add a recipe | Recipe Rally",
    description: "Share one of your recipes with the Recipe Rally community.",
    url: `${SITE_URL}/recipe/new`,
  },
  print: {
    title: "Print meal plan | Recipe Rally",
    description: "A printable view of your Recipe Rally meal plan.",
    url: `${SITE_URL}/print`,
  },
  recipe: {
    title: "Recipe | Recipe Rally",
    description: "A recipe shared on Recipe Rally.",
  },
  group: {
    title: "Group | Recipe Rally",
    description: "A cooking group on Recipe Rally.",
  },
};
