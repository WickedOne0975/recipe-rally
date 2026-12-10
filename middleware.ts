// Edge Middleware: an unknown /recipe/<id> URL must answer 404, not the
// SPA shell.
//
// Vercel serves a prerendered static file for a known recipe id, and the
// catch-all rewrite in vercel.json sends everything else to /index.html
// (HTTP 200) — so a dead recipe link used to look alive. This middleware
// runs before static files and rewrites and checks the id against
// Supabase: a known id (or /recipe/new, the add-recipe form) continues,
// an unknown numeric id gets a real 404 page, a non-numeric id gets a 404
// too. Any failure (no env vars, Supabase down) fails OPEN — the request
// continues to the app — so the site never breaks because of this check.
//
// Edge Runtime: no Node APIs, only Web APIs. Reads the public anon key
// from env (the same vars the build uses); the anon key is public by
// design (it ships in the client bundle), so there is no secret here.

import { next } from "@vercel/edge";

export const config = {
  matcher: ["/recipe/:id"],
};

const NOT_FOUND_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>Recipe not found | Recipe Rally</title>
  </head>
  <body>
    <main>
      <h1>Recipe not found</h1>
      <p>This recipe doesn't exist or was removed.</p>
      <p><a href="https://reciperally.com/discover">Browse recipes on Recipe Rally</a></p>
    </main>
  </body>
</html>`;

function notFound(): Response {
  return new Response(NOT_FOUND_HTML, {
    status: 404,
    headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex" },
  });
}

// Small in-memory cache: known ids live for the life of the isolate,
// "not found" verdicts for 60s (so a recipe added a moment ago still
// resolves quickly once the cache expires).
const knownIds = new Set<string>();
const notFoundAt = new Map<string, number>();

export default async function middleware(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const id = url.pathname.split("/")[2] ?? "";
  // The add-recipe form lives at /recipe/new — not a recipe id.
  if (id === "new" || id === "") return next();
  if (!/^\d+$/.test(id)) return notFound();
  if (knownIds.has(id)) return next();
  const nf = notFoundAt.get(id);
  if (nf !== undefined && Date.now() - nf < 60_000) return notFound();

  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";
  if (!supabaseUrl || !anonKey) return next(); // fail open
  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/recipes?select=id&id=eq.${id}`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    });
    if (!res.ok) return next(); // fail open
    const rows = (await res.json()) as unknown[];
    if (Array.isArray(rows) && rows.length > 0) {
      knownIds.add(id);
      return next();
    }
    notFoundAt.set(id, Date.now());
    return notFound();
  } catch {
    return next(); // fail open
  }
}
