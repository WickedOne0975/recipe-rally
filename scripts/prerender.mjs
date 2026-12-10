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
      `?select=id,title,description,ingredients,instructions,image_path,category,area,servings,time_minutes,source` +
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
  return (
    `<main><p><a href="${SITE_URL}/">Recipe Rally</a></p>` +
    `<h1>${esc(recipe.title)}</h1>` +
    (image ? `<p><img src="${escAttr(image)}" alt="${escAttr(recipe.title)}" /></p>` : "") +
    (recipe.description ? `<p>${esc(recipe.description)}</p>` : "") +
    (facts ? `<p>${facts}</p>` : "") +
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
    image: image ? [image] : undefined,
    recipeCategory: recipe.category || undefined,
    recipeCuisine: recipe.area || undefined,
    recipeYield: recipe.servings ? `${recipe.servings} servings` : undefined,
    totalTime: recipe.time_minutes ? `PT${recipe.time_minutes}M` : undefined,
    recipeIngredient: ingredients,
    recipeInstructions: String(recipe.instructions ?? "")
      .split(/\n+/)
      .filter(Boolean)
      .map((text) => ({ "@type": "HowToStep", text })),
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

function tabBody(tab, recipes) {
  let extra = "";
  if (tab.path === "discover" && recipes.length > 0) {
    const latest = [...recipes].sort((a, b) => b.id - a.id).slice(0, 50);
    extra =
      `<h2>Latest recipes</h2><ul>` +
      latest.map((r) => `<li><a href="${SITE_URL}/recipe/${r.id}">${esc(r.title)}</a></li>`).join("") +
      `</ul>`;
  }
  return (
    `<main><p><a href="${SITE_URL}/">Recipe Rally</a></p>` +
    `<h1>${esc(tab.title.replace(" | Recipe Rally", ""))}</h1><p>${esc(tab.blurb)}</p>${extra}</main>`
  );
}

// --- sitemap ---
function buildSitemap(recipes) {
  const urls = [{ loc: `${SITE_URL}/`, priority: "1.0", changefreq: "daily" }];
  for (const tab of TABS) {
    urls.push({ loc: `${SITE_URL}/${tab.path}`, priority: "0.8", changefreq: "daily" });
  }
  for (const r of recipes) {
    urls.push({ loc: `${SITE_URL}/recipe/${r.id}`, priority: "0.7", changefreq: "weekly" });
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

for (const tab of TABS) {
  writePage(
    `${tab.path}/index.html`,
    renderPage({
      template,
      title: tab.title,
      description: tab.description,
      image: DEFAULT_OG_IMAGE,
      url: `${SITE_URL}/${tab.path}`,
      bodyHtml: tabBody(tab, recipes),
    }),
  );
}

for (const recipe of recipes) {
  const image = recipeImageUrl(recipe.image_path);
  const description = oneLine(
    recipe.description ||
      `${recipe.title} — a ${recipe.category || "recipe"} shared on Recipe Rally.`,
  );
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

writeFileSync(join(distDir, "sitemap.xml"), buildSitemap(recipes), "utf-8");
console.log(
  `[prerender] done: ${recipes.length} recipe pages, ${TABS.length} tab pages, sitemap with ${recipes.length + TABS.length + 1} URLs.`,
);
