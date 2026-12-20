#!/usr/bin/env node
// Remove the build-time prerendered pages from dist/ before a Capacitor
// sync, so the Android app (android/app/src/main/assets/public) does not
// ship ~3,700 static recipe pages (~20 MB) it never serves — the app loads
// local index.html and navigates client-side. Run via `npm run
// build:android`. The web deploy on Vercel keeps the prerendered files.

import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const distDir = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");

for (const dir of [
  "recipe",
  "group",
  "discover",
  "planner",
  "shopping",
  "community",
  "profile",
  "testers",
  "groups",
  "blog",
  "signin",
  "print",
]) {
  const p = join(distDir, dir);
  if (existsSync(p)) {
    rmSync(p, { recursive: true, force: true });
    console.log(`[strip-prerender] removed ${p}`);
  }
}
console.log("[strip-prerender] done — dist/ is ready for `npx cap sync android`.");
