#!/usr/bin/env node
// Build-time prerender for Recipe Rally.
//
// Runs after `vite build` (see package.json "build") both locally and in
// Vercel's build. It fetches every recipe from Supabase (public read, anon
// key) and writes one static HTML file per recipe —
//   dist/recipe/<id>/index.html
// — plus one per tab (dist/discover/index.html, ...) and a full
// dist/sitemap.xml. Each file is the built index.html with the page's
// <title>, description, Open Graph + Twitter card tags and the page's text
// (recipe title, description, ingredients, instructions) already in the
// HTML, so crawlers and link previews read it before any script runs.
//
// Why build-time instead of a serverless function: Vercel serves a static
// file before it applies the SPA-fallback rewrite in vercel.json, so a bot
// asking for /recipe/123 gets the prerendered page with zero runtime cost
// and no paid Vercel feature. Humans get the same file, React boots over
// it (createRoot replaces the prerendered content inside #root) and the
// app behaves exactly as before.
//
// If the Supabase fetch fails (no env vars, network down) the script warns
// loudly but still writes the tab pages + a tab-only sitemap and exits 0,
// so a deploy is never broken by the prerender. Check the build log for
// "[prerender] done:" to confirm the recipe count.
//
// Android: the prerendered files must NOT be copied into the Capacitor
// app (they would bloat the AAB by ~20 MB). Use `npm run build:android`
// (runs scripts/strip-prerender.mjs) before `npx cap sync android`.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SITE_URL = "https://reciperally.com";
const DEFAULT_OG_IMAGE = `${SITE_URL}/rally-celebration.png`;

// Imported library recipes (owned by the community profile) are credited
// to Hempy, who imported them, with the original source named alongside —
// the Wikibooks recipes are CC BY-SA, so that source credit must stay.
// Mirrors IMPORTED_ADDED_BY / sourceLabel() in src/App.tsx — keep in sync.
const COMMUNITY_ID = "11111111-1111-4111-8111-111111111111";
const IMPORTED_ADDED_BY = "Added by Hempy, Recipe Rally AI — under guidance of James Killion";
function sourceLabel(source) {
  if (source === "wikibooks") return "Wikibooks Cookbook";
  if (source === "themealdb") return "TheMealDB";
  return source;
}
function isImported(recipe) {
  return recipe.owner_id === COMMUNITY_ID;
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = join(root, "dist");
const today = new Date().toISOString().slice(0, 10);

// --- env: Vercel build env vars, or a local .env file (never committed) ---
function loadLocalEnv() {
  const envFile = join(root, ".env");
  if (!existsSync(envFile)) return;
  for (const line of readFileSync(envFile, "utf-8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}
loadLocalEnv();
const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";

// --- escaping ---
function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function escAttr(s) {
  return esc(s).replace(/'/g, "&#39;");
}
function oneLine(s, max = 160) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

// Clean a recipe description: the Wikibooks import left "| Category |
// Cuisine" table markup at the front of ~1,200 descriptions, so the
// one-line description used to start with a stray "|". Split on pipes,
// drop empty segments, rejoin — never a leading or doubled separator.
// Mirrors cleanDescription() in src/lib/meta.ts — keep the two in sync.
function cleanDescription(raw) {
  return String(raw ?? "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean)
    .join(" | ");
}

// One-line description for a recipe page: a plain sentence first, then the
// cleaned description (or category/area info when there is none).
// Mirrors recipeDescription() in src/lib/meta.ts — keep the two in sync.
function recipeDescription(recipe) {
  const lead = `Try this ${recipe.title} recipe on Recipe Rally.`;
  const cleaned = cleanDescription(recipe.description);
  if (cleaned) return oneLine(`${lead} ${cleaned}`);
  const kind = [recipe.category, recipe.area ? `${recipe.area} cuisine` : ""]
    .filter(Boolean)
    .join(" — ");
  return kind ? `${lead} A ${kind} recipe.` : lead;
}

// --- template (the built index.html) ---
function loadTemplate() {
  return readFileSync(join(distDir, "index.html"), "utf-8");
}

function upsertMeta(html, attr, key, content) {
  const re = new RegExp(`(<meta\\s+${attr}="${key}"\\s+content=")[^"]*(")`, "i");
  if (re.test(html)) return html.replace(re, `$1${escAttr(content)}$2`);
  return html.replace("</head>", `    <meta ${attr}="${key}" content="${escAttr(content)}" />\n  </head>`);
}

function renderPage({ template, title, description, image, url, type = "website", bodyHtml = "", jsonLd = null }) {
  let html = template;
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  html = upsertMeta(html, "name", "description", description);
  html = upsertMeta(html, "property", "og:type", type);
  html = upsertMeta(html, "property", "og:site_name", "Recipe Rally");
  html = upsertMeta(html, "property", "og:title", title);
  html = upsertMeta(html, "property", "og:description", description);
  html = upsertMeta(html, "property", "og:image", image);
  html = upsertMeta(html, "property", "og:url", url);
  html = upsertMeta(html, "name", "twitter:card", "summary_large_image");
  html = upsertMeta(html, "name", "twitter:title", title);
  html = upsertMeta(html, "name", "twitter:description", description);
  html = upsertMeta(html, "name", "twitter:image", image);
  if (!/<link rel="canonical"/.test(html)) {
    html = html.replace("</head>", `    <link rel="canonical" href="${escAttr(url)}" />\n  </head>`);
  } else {
    html = html.replace(/(<link rel="canonical" href=")[^"]*(")/, `$1${escAttr(url)}$2`);
  }
  if (jsonLd) {
    html = html.replace(
      "</head>",
      `    <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>\n  </head>`,
    );
  }
  if (bodyHtml) {
    if (/<div id="root"><\/div>/.test(html)) {
      html = html.replace('<div id="root"></div>', `<div id="root">${bodyHtml}</div>`);
    } else {
      console.warn("[prerender] WARNING: <div id=\"root\"></div> not found in template — page has meta only.");
    }
  }
  return html;
}

function writePage(relPath, html) {
  const out = join(distDir, relPath);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html, "utf-8");
}

// --- Supabase: fetch every recipe (public read) ---
async function fetchAllRecipes() {
  const rows = [];
  const pageSize = 1000;
  let offset = 0;
  for (;;) {
    const url =
      `${supabaseUrl}/rest/v1/recipes` +
      `?select=id,title,description,ingredients,instructions,image_path,category,area,servings,time_minutes,source,source_url,owner_id` +
      `&order=id.asc&limit=${pageSize}&offset=${offset}`;
    const res = await fetch(url, {
      headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` },
    });
    if (!res.ok) throw new Error(`Supabase recipes fetch failed: HTTP ${res.status}`);
    const page = await res.json();
    rows.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }
  return rows;
}

function recipeImageUrl(imagePath) {
  if (!imagePath) return null;
  if (/^https?:\/\//.test(imagePath)) return imagePath;
  return `${supabaseUrl}/storage/v1/object/public/photos/${imagePath}`;
}

function recipeBody(recipe, image) {
  const ingredients = Array.isArray(recipe.ingredients) ? recipe.ingredients : [];
  const ingItems = ingredients
    .map((i) => `<li>${esc(i.measure ? `${i.measure} ${i.name}` : i.name)}</li>`)
    .join("");
  const instructions = String(recipe.instructions ?? "").slice(0, 4000);
  const steps = instructions
    .split(/\n+/)
    .filter(Boolean)
    .map((p) => `<p>${esc(p)}</p>`)
    .join("");
  const facts = [
    recipe.category ? esc(recipe.category) : "",
    recipe.area ? esc(recipe.area) : "",
    recipe.servings ? `Serves ${recipe.servings}` : "",
    recipe.time_minutes ? `${recipe.time_minutes} minutes` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const cleanedDescription = cleanDescription(recipe.description);
  const credit = isImported(recipe)
    ? `<p>${esc(IMPORTED_ADDED_BY)}</p>` +
      `<p>Source: ` +
      (recipe.source_url
        ? `<a href="${escAttr(recipe.source_url)}">${esc(sourceLabel(recipe.source))}</a>`
        : esc(sourceLabel(recipe.source))) +
      `</p>`
    : "";
  return (
    `<main><p><a href="${SITE_URL}/">Recipe Rally</a></p>` +
    `<h1>${esc(recipe.title)}</h1>` +
    (image ? `<p><img src="${escAttr(image)}" alt="${escAttr(recipe.title)}" /></p>` : "") +
    (cleanedDescription ? `<p>${esc(cleanedDescription)}</p>` : "") +
    (facts ? `<p>${facts}</p>` : "") +
    credit +
    (ingItems ? `<h2>Ingredients</h2><ul>${ingItems}</ul>` : "") +
    (steps ? `<h2>Instructions</h2>${steps}` : "") +
    `<p><a href="${SITE_URL}/recipe/${recipe.id}">View this recipe on Recipe Rally</a></p></main>`
  );
}

function recipeJsonLd(recipe, image, description) {
  const ingredients = (Array.isArray(recipe.ingredients) ? recipe.ingredients : []).map((i) =>
    i.measure ? `${i.measure} ${i.name}` : i.name,
  );
  return {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: recipe.title,
    description,
    image: [image ?? DEFAULT_OG_IMAGE],
    keywords: [recipe.category, recipe.area].filter(Boolean).join(", ") || undefined,
    recipeCategory: recipe.category || undefined,
    recipeCuisine: recipe.area || undefined,
    recipeYield: recipe.servings ? `${recipe.servings} servings` : undefined,
    totalTime: recipe.time_minutes ? `PT${recipe.time_minutes}M` : undefined,
    author: isImported(recipe)
      ? { "@type": "Person", name: "Hempy, Recipe Rally AI — under guidance of James Killion" }
      : undefined,
    isBasedOn: isImported(recipe) && recipe.source_url ? recipe.source_url : undefined,
    recipeIngredient: ingredients,
    recipeInstructions: String(recipe.instructions ?? "")
      .split(/\n+/)
      .filter(Boolean)
      .map((text, i) => ({
        "@type": "HowToStep",
        name: `Step ${i + 1}`,
        text,
        url: `${SITE_URL}/recipe/${recipe.id}#step-${i + 1}`,
      })),
  };
}

// --- tab pages ---
const TABS = [
  {
    path: "discover",
    title: "Discover recipes | Recipe Rally",
    description:
      "Browse thousands of recipes shared by home cooks — search, filter by keto or gluten-free, and save the ones you love.",
    blurb:
      "Discover recipes shared by home cooks from around the world. Search by name or ingredient, filter by keto or gluten-free, and save the ones you love to your meal plan.",
  },
  {
    path: "planner",
    title: "Meal planner | Recipe Rally",
    description: "Plan breakfast, lunch, dinner and more — your shopping list builds itself from your plan.",
    blurb:
      "Plan breakfast, lunch, dinner, dessert and snacks for the week — or any custom meal. Your shopping list builds itself from your plan.",
  },
  {
    path: "shopping",
    title: "Shopping list | Recipe Rally",
    description: "Your shopping list, built automatically from your meal plan, with cost estimates and aisle sections.",
    blurb:
      "Your shopping list, built automatically from the recipes on your meal plan, with cost estimates and store sections.",
  },
  {
    path: "blog",
    title: "Blog | Recipe Rally",
    description:
      "Kitchen stories, family recipes and cooking tips from Recipe Rally cooks. Anyone can read — members can write.",
    blurb:
      "Kitchen stories, family recipes and cooking tips from Recipe Rally cooks. Anyone can read — members can write their own.",
  },
  {
    path: "community",
    title: "Community | Recipe Rally",
    description:
      "See what fellow cooks are sharing — recipes, photos and kitchen wins from the Recipe Rally community.",
    blurb: "See what fellow cooks are sharing — recipes, photos and kitchen wins from the Recipe Rally community.",
  },
  {
    path: "groups",
    title: "Groups | Recipe Rally",
    description:
      "Cook together: family, roommates and potluck crews sharing menus and shopping lists in one place.",
    blurb:
      "Cook together: family, roommates and potluck crews sharing menus and shopping lists in one place. Create a group, invite the people you cook with, and share a menu.",
  },
  {
    path: "profile",
    title: "My profile | Recipe Rally",
    description: "Your recipes, reviews and tester tools on Recipe Rally.",
    blurb: "Your Recipe Rally profile — your recipes, your reviews, and your tester tools.",
  },
  {
    path: "testers",
    title: "Testers | Recipe Rally",
    description: "Help test Recipe Rally — try new builds first, report bugs and shape the app.",
    blurb: "Help test Recipe Rally — try new builds first, report bugs and shape the app.",
  },
];

function tabBody(tab, recipes, posts = [], blogPosts = []) {
  let extra = "";
  if (tab.path === "discover" && recipes.length > 0) {
    const latest = [...recipes].sort((a, b) => b.id - a.id).slice(0, 50);
    extra =
      `<h2>Latest recipes</h2><ul>` +
      latest.map((r) => `<li><a href="${SITE_URL}/recipe/${r.id}">${esc(r.title)}</a></li>`).join("") +
      `</ul>`;
  }
  if (tab.path === "community") {
    return communityBody(posts, recipes);
  }
  if (tab.path === "blog") {
    return blogIndexBody(blogPosts);
  }
  return (
    `<main><p><a href="${SITE_URL}/">Recipe Rally</a></p>` +
    `<h1>${esc(tab.title.replace(" | Recipe Rally", ""))}</h1><p>${esc(tab.blurb)}</p>${extra}</main>`
  );
}


// Blog index: real published posts with links, or an honest empty state
// (no fake posts are ever seeded). Post pages are written per slug below.
function blogIndexBody(blogPosts) {
  const list =
    blogPosts.length > 0
      ? `<h2>Latest posts</h2>` +
        blogPosts
          .map(
            (p) =>
              `<article><h3><a href="${SITE_URL}/blog/${escAttr(p.slug)}">${esc(p.title)}</a></h3>` +
              (p.excerpt ? `<p>${esc(oneLine(p.excerpt, 300))}</p>` : "") +
              `<p>${esc(p.category || "Kitchen stories")} · ${esc(String(p.created_at || "").slice(0, 10))}</p></article>`,
          )
          .join("")
      : `<p>No blog posts yet — be the first to share a kitchen story.</p>`;
  return (
    `<main><p><a href="${SITE_URL}/">Recipe Rally</a></p>` +
    `<h1>Blog</h1><p>Kitchen stories, family recipes and cooking tips from Recipe Rally cooks. Anyone can read — members can write their own.</p>` +
    list +
    `</main>`
  );
}

function blogPostBody(post, image) {
  const paragraphs = String(post.body ?? "")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b) => {
      if (b.startsWith("## ")) return `<h2>${esc(b.slice(3))}</h2>`;
      if (b.startsWith("### ")) return `<h3>${esc(b.slice(4))}</h3>`;
      const lines = b.split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines.length > 0 && lines.every((l) => l.startsWith("- "))) {
        return `<ul>${lines.map((l) => `<li>${esc(l.slice(2))}</li>`).join("")}</ul>`;
      }
      return `<p>${esc(lines.join(" "))}</p>`;
    })
    .join("");
  return (
    `<main><p><a href="${SITE_URL}/blog">Recipe Rally Blog</a></p>` +
    `<h1>${esc(post.title)}</h1>` +
    `<p>${esc(post.category || "Kitchen stories")} · ${esc(String(post.created_at || "").slice(0, 10))}</p>` +
    (image ? `<p><img src="${escAttr(image)}" alt="${escAttr(post.title)}" /></p>` : "") +
    (post.excerpt ? `<p>${esc(post.excerpt)}</p>` : "") +
    paragraphs +
    `<p><a href="${SITE_URL}/blog/${escAttr(post.slug)}">Read and comment on Recipe Rally</a></p></main>`
  );
}

function blogPostJsonLd(post, image, description) {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description,
    image: image ? [image] : undefined,
    datePublished: post.created_at || undefined,
    dateModified: post.updated_at || post.created_at || undefined,
    articleSection: post.category || undefined,
    mainEntityOfPage: `${SITE_URL}/blog/${post.slug}`,
  };
}

// Community page: the actual recent posts (text + author + recipe link
// when a post is about a recipe), then the latest recipes. When there are
// no posts yet — or the posts fetch failed — the page still carries the
// intro and real recipe links, never a bare shell.
function communityBody(posts, recipes) {
  const byId = new Map(recipes.map((r) => [r.id, r]));
  let postsHtml = "";
  if (posts.length > 0) {
    postsHtml =
      `<h2>Recent posts</h2>` +
      posts
        .map((p) => {
          const r = p.recipe_id ? byId.get(p.recipe_id) : null;
          const body = oneLine(p.body ?? "", 500);
          return (
            `<article><p>${esc(body)}</p>` +
            `<p>— ${esc(p.author_name ?? "A cook")}` +
            (r ? ` · <a href="${SITE_URL}/recipe/${r.id}">${esc(r.title)}</a>` : "") +
            `</p></article>`
          );
        })
        .join("");
  } else {
    postsHtml =
      `<p>No posts yet — be the first to share a recipe, a photo, or a kitchen win with the community.</p>`;
  }
  const latest = [...recipes].sort((a, b) => b.id - a.id).slice(0, 20);
  const list =
    latest.length > 0
      ? `<h2>Latest recipes</h2><ul>` +
        latest.map((r) => `<li><a href="${SITE_URL}/recipe/${r.id}">${esc(r.title)}</a></li>`).join("") +
        `</ul>`
      : `<p><a href="${SITE_URL}/discover">Browse recipes</a></p>`;
  return (
    `<main><p><a href="${SITE_URL}/">Recipe Rally</a></p>` +
    `<h1>Community</h1><p>See what fellow cooks are sharing — recipes, photos and kitchen wins from the Recipe Rally community.</p>` +
    postsHtml +
    list +
    `</main>`
  );
}

// Homepage: the same treatment as Discover — intro + latest recipes with
// links — so the front door has readable text, not just the app shell.
// The app's default landing view is Discover, so mirroring its content is
// the honest choice. Written over dist/index.html itself (the template is
// already loaded in memory by then).
function homeBody(recipes) {
  const latest = [...recipes].sort((a, b) => b.id - a.id).slice(0, 50);
  const list =
    latest.length > 0
      ? `<h2>Latest recipes</h2><ul>` +
        latest.map((r) => `<li><a href="${SITE_URL}/recipe/${r.id}">${esc(r.title)}</a></li>`).join("") +
        `</ul>`
      : `<p><a href="${SITE_URL}/discover">Browse recipes</a></p>`;
  return (
    `<main><h1>Recipe Rally</h1>` +
    `<p>Share recipes, plan meals and build shopping lists automatically — free to join. ` +
    `Browse thousands of recipes shared by home cooks, save the ones you love, and plan your week.</p>` +
    list +
    `</main>`
  );
}

// --- sitemap ---
function buildSitemap(recipes, blogPosts = []) {
  const urls = [{ loc: `${SITE_URL}/`, priority: "1.0", changefreq: "daily" }];
  for (const tab of TABS) {
    urls.push({ loc: `${SITE_URL}/${tab.path}`, priority: "0.8", changefreq: "daily" });
  }
  for (const r of recipes) {
    urls.push({ loc: `${SITE_URL}/recipe/${r.id}`, priority: "0.7", changefreq: "weekly" });
  }
  for (const p of blogPosts) {
    urls.push({ loc: `${SITE_URL}/blog/${p.slug}`, priority: "0.7", changefreq: "weekly" });
  }
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls
      .map(
        (u) =>
          `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`,
      )
      .join("\n") +
    `\n</urlset>\n`
  );
}

// --- Supabase: fetch recent community posts (public read) ---
async function fetchPosts() {
  const url =
    `${supabaseUrl}/rest/v1/posts` +
    `?select=id,author_name,body,recipe_id,photo_path,created_at` +
    `&order=created_at.desc&limit=50`;
  const res = await fetch(url, {
    headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` },
  });
  if (!res.ok) throw new Error(`Supabase posts fetch failed: HTTP ${res.status}`);
  return await res.json();
}


// --- Supabase: fetch published blog posts (public read) ---
// Before migration 0010 runs the table does not exist; that is a
// warning, never a broken build — /blog prerenders its empty state.
async function fetchBlogPosts() {
  const url =
    `${supabaseUrl}/rest/v1/blog_posts` +
    `?select=id,slug,title,excerpt,body,cover_path,category,created_at,updated_at` +
    `&status=eq.published&order=created_at.desc&limit=500`;
  const res = await fetch(url, {
    headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}` },
  });
  if (!res.ok) throw new Error(`Supabase blog fetch failed: HTTP ${res.status}`);
  return await res.json();
}

// --- main ---
const template = loadTemplate();
let recipes = [];
if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    "[prerender] WARNING: VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY not set — writing tab pages + tab-only sitemap; recipe pages skipped.",
  );
} else {
  try {
    recipes = await fetchAllRecipes();
    console.log(`[prerender] fetched ${recipes.length} recipes from Supabase.`);
  } catch (e) {
    console.warn(`[prerender] WARNING: recipe fetch failed (${e.message}) — writing tab pages + tab-only sitemap.`);
    recipes = [];
  }
}

let posts = [];
if (supabaseUrl && supabaseAnonKey) {
  try {
    posts = await fetchPosts();
    console.log(`[prerender] fetched ${posts.length} community posts from Supabase.`);
  } catch (e) {
    console.warn(
      `[prerender] WARNING: posts fetch failed (${e.message}) — community page falls back to intro + latest recipes.`,
    );
    posts = [];
  }
}

let blogPosts = [];
if (supabaseUrl && supabaseAnonKey) {
  try {
    blogPosts = await fetchBlogPosts();
    console.log(`[prerender] fetched ${blogPosts.length} blog posts from Supabase.`);
  } catch (e) {
    console.warn(
      `[prerender] WARNING: blog fetch failed (${e.message}) — blog page falls back to its empty state.`,
    );
    blogPosts = [];
  }
}

for (const tab of TABS) {
  writePage(
    `${tab.path}/index.html`,
    renderPage({
      template,
      title: tab.title,
      description: tab.description,
      image: DEFAULT_OG_IMAGE,
      url: `${SITE_URL}/${tab.path}`,
      bodyHtml: tabBody(tab, recipes, posts, blogPosts),
    }),
  );
}

// Homepage: same treatment as Discover — intro + latest recipes — written
// over dist/index.html itself. Without this the front door is just the app
// shell and search engines find nothing there.
writeFileSync(
  join(distDir, "index.html"),
  renderPage({
    template,
    title: "Recipe Rally — Share recipes, plan meals & build shopping lists",
    description:
      "Recipe Rally — share recipes, plan meals and build shopping lists automatically. Free to join.",
    image: DEFAULT_OG_IMAGE,
    url: `${SITE_URL}/`,
    bodyHtml: homeBody(recipes),
  }),
  "utf-8",
);

for (const recipe of recipes) {
  const image = recipeImageUrl(recipe.image_path);
  const description = recipeDescription(recipe);
  writePage(
    `recipe/${recipe.id}/index.html`,
    renderPage({
      template,
      title: `${recipe.title} | Recipe Rally`,
      description,
      image: image ?? DEFAULT_OG_IMAGE,
      url: `${SITE_URL}/recipe/${recipe.id}`,
      type: "article",
      bodyHtml: recipeBody(recipe, image),
      jsonLd: recipeJsonLd(recipe, image, description),
    }),
  );
}

for (const post of blogPosts) {
  const image = recipeImageUrl(post.cover_path);
  const description = oneLine(post.excerpt || post.body || `${post.title} — a kitchen story on Recipe Rally.`);
  writePage(
    `blog/${post.slug}/index.html`,
    renderPage({
      template,
      title: `${post.title} | Recipe Rally Blog`,
      description,
      image: image ?? DEFAULT_OG_IMAGE,
      url: `${SITE_URL}/blog/${post.slug}`,
      type: "article",
      bodyHtml: blogPostBody(post, image),
      jsonLd: blogPostJsonLd(post, image, description),
    }),
  );
}

writeFileSync(join(distDir, "sitemap.xml"), buildSitemap(recipes, blogPosts), "utf-8");
console.log(
  `[prerender] done: ${recipes.length} recipe pages, ${TABS.length} tab pages, homepage, ${posts.length} community posts, ${blogPosts.length} blog posts, sitemap with ${recipes.length + blogPosts.length + TABS.length + 1} URLs.`,
);
