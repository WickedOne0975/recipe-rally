// Uploads the 21 seeded recipe photos (supabase/seed-photos/*.jpg) into the
// `photos` Storage bucket under mealdb/<idMeal>.jpg — the paths that
// supabase/seed.sql points at.
//
// Run AFTER creating the Supabase project and running 0001_init.sql:
//   SUPABASE_URL=https://your-project-ref.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=your-service-role-key \
//   npm run seed-photos
//
// The service-role key bypasses row level security and must NEVER be put
// in the frontend or committed to git. It lives only in your terminal for
// this one command. (The in-app "Load community recipes" button does the
// same uploads through the signed-in user instead, if you prefer that path.)

import { createClient } from "@supabase/supabase-js";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first (see the header of this file).");
  process.exit(1);
}

const supabase = createClient(url, serviceKey);
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "supabase", "seed-photos");

const files = (await readdir(dir)).filter((f) => f.endsWith(".jpg")).sort();
let uploaded = 0;
for (const file of files) {
  const bytes = await readFile(path.join(dir, file));
  const { error } = await supabase.storage
    .from("photos")
    .upload(`mealdb/${file}`, bytes, { contentType: "image/jpeg", upsert: true });
  if (error) {
    console.error(`  FAIL ${file}: ${error.message}`);
  } else {
    uploaded += 1;
    console.log(`  ok   mealdb/${file}`);
  }
}
console.log(`Uploaded ${uploaded}/${files.length} seed photos.`);
