// Recipe Rally content translation (Phase F, Dec 19, 2026).
//
// POST /api/translate { entity_type: "recipe" | "blog", entity_id, lang }
// Translates a published recipe / blog post with Google Cloud Translation
// API v2 and caches the result in the Supabase `translations` table
// (migration 0012), so each item is translated once per language.
//
// The source text is fetched from Supabase here, never taken from the
// client, so nobody can poison the cache with fake "translations".
// The Google API key lives only in the Vercel env var
// GOOGLE_TRANSLATE_API_KEY — never in the client bundle. Without it the
// endpoint answers 503 { error: "not_configured" } and the app shows a
// friendly "being set up" message.

const LANGS = ["es", "pt", "fr", "de", "it", "ar", "hi", "zh", "ja", "ko", "ru", "tl"];
// Google codes differ from ours for Chinese.
const GOOGLE_LANG = { zh: "zh-CN" };

function supabaseConfig() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;
  return url && key ? { url: url.replace(/\/$/, ""), key } : null;
}

async function sbFetch(cfg, path, init = {}) {
  const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
    signal: AbortSignal.timeout(8000),
    ...init,
    headers: {
      apikey: cfg.key,
      Authorization: `Bearer ${cfg.key}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  return res;
}

function decodeEntities(text) {
  return text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

// Split long text into Google-sized chunks on paragraph boundaries.
function chunk(text, max = 4000) {
  if (text.length <= max) return [text];
  const parts = [];
  let current = "";
  for (const para of text.split(/\n+/)) {
    if (current && current.length + para.length + 1 > max) {
      parts.push(current);
      current = para;
    } else {
      current = current ? `${current}\n${para}` : para;
    }
    while (current.length > max) {
      parts.push(current.slice(0, max));
      current = current.slice(max);
    }
  }
  if (current) parts.push(current);
  return parts;
}

async function googleTranslate(apiKey, texts, lang) {
  // Flatten fields into chunks, remembering how to reassemble each field.
  const jobs = texts.map((text) => chunk(text || ""));
  const flat = jobs.flat();
  const out = [];
  // Google accepts many q values per request; keep requests modest.
  for (let i = 0; i < flat.length; i += 50) {
    const batch = flat.slice(i, i + 50);
    const res = await fetch(
      `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          q: batch,
          target: GOOGLE_LANG[lang] || lang,
          format: "text",
        }),
      },
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Google Translate ${res.status}: ${detail.slice(0, 200)}`);
    }
    const data = await res.json();
    for (const tr of data?.data?.translations ?? []) {
      out.push(decodeEntities(tr.translatedText ?? ""));
    }
  }
  if (out.length !== flat.length) throw new Error("Google Translate returned a partial result");
  let at = 0;
  return jobs.map((parts) => {
    const slice = out.slice(at, at + parts.length);
    at += parts.length;
    return slice.join("\n");
  });
}


// MyMemory free translation (no key, no card). ~500 chars per query,
// daily quota higher with a contact email. Quality below Google but
// real translation today; cache means each item is done once.
async function myMemoryTranslate(texts, lang) {
  const target = lang === "zh" ? "zh-CN" : lang;
  const out = [];
  for (const text of texts) {
    const parts = chunk(text || "", 450);
    const done = [];
    for (const part of parts) {
      if (!part.trim()) { done.push(part); continue; }
      const url = "https://api.mymemory.translated.net/get?q=" +
        encodeURIComponent(part) + "&langpair=en|" + target +
        "&de=hello@reciperally.com";
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`MyMemory ${res.status}`);
      const data = await res.json();
      const t = data?.responseData?.translatedText;
      if (!t || /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(t)) {
        throw new Error("MyMemory quota/limit");
      }
      done.push(decodeEntities(t));
    }
    out.push(done.join("\n"));
  }
  return out;
}

export async function GET() {
  return Response.json({ error: "method_not_allowed" }, { status: 405 });
}

export async function POST(req) {
  const { entity_type, entity_id, lang } = (await req.json().catch(() => null)) ?? {};
  if (
    (entity_type !== "recipe" && entity_type !== "blog") ||
    !Number.isInteger(entity_id) ||
    !LANGS.includes(lang)
  ) {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }

  const cfg = supabaseConfig();
  if (!cfg) {
    return Response.json({ error: "not_configured", message: "Translation is being set up — check back soon." }, { status: 503 });
  }

  try {
    // 1) Cache first — a hit costs nothing and needs no API key.
    const cacheRes = await sbFetch(
      cfg,
      `translations?entity_type=eq.${entity_type}&entity_id=eq.${entity_id}&lang=eq.${lang}&select=payload`,
    );
    if (cacheRes.ok) {
      const rows = await cacheRes.json();
      if (rows?.[0]?.payload) {
        return Response.json({ payload: rows[0].payload, cached: true }, { status: 200 });
      }
    }
    // If the translations table does not exist yet (migration 0012 not
    // run), cacheRes is not ok — fall through; translation still works,
    // it just is not cached.

    const apiKey = process.env.GOOGLE_TRANSLATE_API_KEY;
    // No Google key yet (billing needs $50 available — James, Dec 19):
    // fall back to MyMemory's free API. If the key is added later,
    // Google takes over automatically.
    const translate = apiKey
      ? (texts, lang) => googleTranslate(apiKey, texts, lang)
      : (texts, lang) => myMemoryTranslate(texts, lang);

    // 2) Fetch the source from Supabase (published only).
    const table = entity_type === "recipe" ? "recipes" : "blog_posts";
    const srcRes = await sbFetch(cfg, `${table}?id=eq.${entity_id}&select=*`);
    if (!srcRes.ok) throw new Error(`source fetch ${srcRes.status}`);
    const [row] = await srcRes.json();
    if (!row || (row.status && row.status !== "published")) {
      return Response.json({ error: "not_found" }, { status: 404 });
      return;
    }

    let fields;
    let payload;
    if (entity_type === "recipe") {
      const ingredientNames = (row.ingredients ?? []).map((i) => i?.name ?? "");
      fields = [row.title ?? "", row.description ?? "", ingredientNames.join("\n"), row.instructions ?? ""];
      const [title, description, ingredientsText, instructions] = await translate(fields, lang);
      payload = {
        title,
        description,
        ingredient_names: ingredientsText ? ingredientsText.split("\n") : [],
        instructions,
      };
    } else {
      fields = [row.title ?? "", row.excerpt ?? "", row.body ?? ""];
      const [title, excerpt, body] = await translate(fields, lang);
      payload = { title, excerpt, body };
    }

    // 3) Cache for everyone after this cook (best-effort).
    await sbFetch(cfg, "translations", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify({ entity_type, entity_id, lang, payload }),
    }).catch(() => null);

    return Response.json({ payload, cached: false }, { status: 200 });
  } catch (err) {
    console.error("translate failed", err);
    return Response.json({ error: "translate_failed", message: "Translation hiccuped — try again in a bit." }, { status: 502 });
  }
}
