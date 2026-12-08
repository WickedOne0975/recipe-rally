// Diet tags, computed from a recipe's ingredient list.
//
// These are a starting filter, not a medical guarantee: a recipe is
// tagged keto when none of its ingredients is an obvious high-carb food,
// and gluten-free when none of its ingredients is an obvious source of
// gluten. Anything the ingredient list doesn't spell out (hidden gluten
// in a sauce, cross-contamination, exact carb counts) is not covered, so
// the UI says so wherever these tags appear.

import type { Ingredient } from "./nutrition";

export type DietTags = {
  keto: boolean;
  glutenFree: boolean;
};

// Whole words that mean the ingredient contains gluten.
const GLUTEN_WORDS = new Set([
  "wheat", "barley", "rye", "bread", "pasta", "spaghetti", "macaroni",
  "noodle", "noodles", "couscous", "bulgur", "semolina", "spelt", "farro",
  "kamut", "durum", "cracker", "crackers", "pretzel", "pretzels", "bagel",
  "bagels", "bun", "buns", "tortilla", "tortillas", "dough", "pastry",
  "breadcrumb", "breadcrumbs", "crouton", "croutons", "oat", "oats",
  "oatmeal", "malt", "seitan", "beer", "cake", "cakes", "cookie", "cookies",
  "biscuit", "biscuits", "muffin", "muffins", "pancake", "pancakes",
  "waffle", "waffles", "pie", "pies", "panko", "stuffing", "graham",
  "farina", "flour",
]);

// Phrases that mean the ingredient contains gluten.
const GLUTEN_PHRASES = ["soy sauce"];

// Flours that are gluten-free even though the word "flour" is present.
const GLUTEN_FREE_FLOURS = [
  "almond", "coconut", "rice", "chickpea", "buckwheat", "tapioca",
  "potato", "corn", "cassava", "sorghum", "teff", "gluten-free",
];

// Whole words that mean the ingredient is an obvious high-carb food.
const KETO_WORDS = new Set([
  "sugar", "honey", "syrup", "molasses", "agave", "rice", "potato",
  "potatoes", "pasta", "spaghetti", "macaroni", "noodle", "noodles",
  "bread", "corn", "bean", "beans", "lentil", "lentils", "chickpea",
  "chickpeas", "oat", "oats", "oatmeal", "banana", "bananas", "apple",
  "apples", "juice", "flour", "couscous", "bulgur", "tortilla",
  "tortillas", "cake", "cakes", "cookie", "cookies", "muffin", "muffins",
  "pancake", "pancakes", "waffle", "waffles", "pie", "pies", "cracker",
  "crackers", "pretzel", "pretzels", "bagel", "bagels", "bun", "buns",
  "dough", "pastry", "pizza", "yam", "yams", "cassava", "sago",
  "plantain", "plantains", "taro", "marmalade", "jam", "jelly", "quinoa",
  "granola", "cereal", "dates", "raisins", "figs", "mango", "pineapple",
  "grapes", "stuffing", "panko",
]);

// Phrases that mean the ingredient is an obvious high-carb food.
const KETO_PHRASES = ["ice cream", "sweet potato", "sweet potatoes", "condensed milk"];

// Flours low-carb enough to stay keto even though the word "flour" is present.
const KETO_FLOURS = ["almond", "coconut"];

function wordsOf(name: string): string[] {
  return name.toLowerCase().match(/[a-z][a-z\-']*/g) ?? [];
}

function hasBadWord(names: string[], bad: Set<string>, okFlours: string[]): boolean {
  for (const name of names) {
    const lower = name.toLowerCase();
    const words = wordsOf(name);
    for (const w of words) {
      if (!bad.has(w)) continue;
      // "flour" is only a problem when it isn't a flour from the ok list.
      if (w === "flour" && okFlours.some((f) => lower.includes(f))) continue;
      return true;
    }
  }
  return false;
}

function hasBadPhrase(names: string[], phrases: string[]): boolean {
  for (const name of names) {
    const lower = name.toLowerCase();
    if (phrases.some((p) => lower.includes(p))) return true;
  }
  return false;
}

export function dietTagsForIngredients(ingredients: Ingredient[]): DietTags {
  const names = (ingredients ?? []).map((i) => i.name ?? "").filter((n) => n.trim());
  // No ingredient list, no tags: never guess.
  if (names.length === 0) return { keto: false, glutenFree: false };
  const glutenFree =
    !hasBadWord(names, GLUTEN_WORDS, GLUTEN_FREE_FLOURS) &&
    !hasBadPhrase(names, GLUTEN_PHRASES);
  const keto =
    !hasBadWord(names, KETO_WORDS, KETO_FLOURS) &&
    !hasBadPhrase(names, KETO_PHRASES);
  return { keto, glutenFree };
}
