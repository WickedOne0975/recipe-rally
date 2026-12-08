// Nutrition estimation, ported verbatim from the prototype's server
// (server/src/actions.ts). Per-100g values are consistent with USDA
// FoodData Central reference entries and are used only for clearly
// labelled estimates — never presented as exact nutrition.

export type Ingredient = { name: string; measure: string };

// Parse a measure like "1 1/2 cups", "400g", "2 tbsp" into quantity + unit.
export function parseMeasure(measure: string): { qty: number | null; unit: string } {
  const m = measure.trim().toLowerCase();
  if (!m) return { qty: null, unit: "" };
  const mixed = m.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)\s*(.*)$/);
  if (mixed) {
    const whole = Number(mixed[1]);
    const num = Number(mixed[2]);
    const den = Number(mixed[3]);
    return { qty: whole + (den > 0 ? num / den : 0), unit: (mixed[4] ?? "").trim() };
  }
  const frac = m.match(/^(\d+)\s*\/\s*(\d+)\s*(.*)$/);
  if (frac) {
    const num = Number(frac[1]);
    const den = Number(frac[2]);
    return { qty: den > 0 ? num / den : null, unit: (frac[3] ?? "").trim() };
  }
  const plain = m.match(/^([\d.]+)\s*(.*)$/);
  if (plain) return { qty: Number(plain[1]), unit: (plain[2] ?? "").trim() };
  return { qty: null, unit: m };
}

const GRAMS_PER_UNIT: Record<string, number> = {
  g: 1, gram: 1, grams: 1,
  kg: 1000, kilogram: 1000, kilograms: 1000,
  ml: 1, l: 1000, litre: 1000, liter: 1000, litres: 1000, liters: 1000,
  cup: 240, cups: 240,
  tbsp: 15, tbs: 15, tablespoon: 15, tablespoons: 15,
  tsp: 5, teaspoon: 5, teaspoons: 5,
  oz: 28.35, ounce: 28.35, ounces: 28.35,
  lb: 453.6, lbs: 453.6, pound: 453.6, pounds: 453.6,
  clove: 3, cloves: 3,
  can: 400, cans: 400, tin: 400, tins: 400,
  slice: 25, slices: 25,
  piece: 100, pieces: 100,
  "": 100,
};

export function measureToGrams(measure: string): number | null {
  const { qty, unit } = parseMeasure(measure);
  if (qty === null) return null;
  const u = unit.replace(/[^a-z ]/g, "").trim();
  const per = GRAMS_PER_UNIT[u] ?? GRAMS_PER_UNIT[u.replace(/s$/, "")] ?? null;
  if (per === null) return null;
  return qty * per;
}

// Per-100g nutrition for common ingredients.
const NUTRITION_PER_100G: [string, { kcal: number; protein: number; carbs: number; fat: number }][] = [
  ["chicken", { kcal: 165, protein: 31, carbs: 0, fat: 3.6 }],
  ["beef", { kcal: 250, protein: 26, carbs: 0, fat: 15 }],
  ["pork", { kcal: 242, protein: 27, carbs: 0, fat: 14 }],
  ["salmon", { kcal: 208, protein: 20, carbs: 0, fat: 13 }],
  ["fish", { kcal: 105, protein: 22, carbs: 0, fat: 1.5 }],
  ["prawn", { kcal: 99, protein: 24, carbs: 0.2, fat: 0.3 }],
  ["shrimp", { kcal: 99, protein: 24, carbs: 0.2, fat: 0.3 }],
  ["egg", { kcal: 155, protein: 13, carbs: 1.1, fat: 11 }],
  ["milk", { kcal: 42, protein: 3.4, carbs: 5, fat: 1 }],
  ["cream", { kcal: 195, protein: 2.9, carbs: 3.7, fat: 19 }],
  ["cheese", { kcal: 402, protein: 25, carbs: 1.3, fat: 33 }],
  ["butter", { kcal: 717, protein: 0.9, carbs: 0.1, fat: 81 }],
  ["olive oil", { kcal: 884, protein: 0, carbs: 0, fat: 100 }],
  ["oil", { kcal: 884, protein: 0, carbs: 0, fat: 100 }],
  ["flour", { kcal: 364, protein: 10, carbs: 76, fat: 1 }],
  ["sugar", { kcal: 387, protein: 0, carbs: 100, fat: 0 }],
  ["rice", { kcal: 365, protein: 7.1, carbs: 80, fat: 0.7 }],
  ["pasta", { kcal: 371, protein: 13, carbs: 75, fat: 1.5 }],
  ["spaghetti", { kcal: 371, protein: 13, carbs: 75, fat: 1.5 }],
  ["potato", { kcal: 77, protein: 2, carbs: 17, fat: 0.1 }],
  ["onion", { kcal: 40, protein: 1.1, carbs: 9.3, fat: 0.1 }],
  ["tomato", { kcal: 18, protein: 0.9, carbs: 3.9, fat: 0.2 }],
  ["garlic", { kcal: 149, protein: 6.4, carbs: 33, fat: 0.5 }],
  ["carrot", { kcal: 41, protein: 0.9, carbs: 10, fat: 0.2 }],
  ["broccoli", { kcal: 34, protein: 2.8, carbs: 6.6, fat: 0.4 }],
  ["spinach", { kcal: 23, protein: 2.9, carbs: 3.6, fat: 0.4 }],
  ["mushroom", { kcal: 22, protein: 3.1, carbs: 3.3, fat: 0.3 }],
  ["pepper", { kcal: 31, protein: 1, carbs: 6, fat: 0.3 }],
  ["chocolate", { kcal: 546, protein: 4.9, carbs: 61, fat: 31 }],
  ["bread", { kcal: 265, protein: 9, carbs: 49, fat: 3.2 }],
  ["yogurt", { kcal: 59, protein: 3.5, carbs: 4.7, fat: 3.3 }],
  ["lentil", { kcal: 353, protein: 25, carbs: 60, fat: 1.1 }],
  ["bean", { kcal: 347, protein: 21, carbs: 63, fat: 1.2 }],
  ["chickpea", { kcal: 364, protein: 19, carbs: 61, fat: 6 }],
  ["avocado", { kcal: 160, protein: 2, carbs: 9, fat: 15 }],
  ["banana", { kcal: 89, protein: 1.1, carbs: 23, fat: 0.3 }],
  ["apple", { kcal: 52, protein: 0.3, carbs: 14, fat: 0.2 }],
  ["lemon", { kcal: 29, protein: 1.1, carbs: 9.3, fat: 0.3 }],
  ["honey", { kcal: 304, protein: 0.3, carbs: 82, fat: 0 }],
];

export type NutritionEstimate = {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  matched: number;
  total: number;
};

/**
 * Estimated nutrition PER SERVING for a recipe. Per-serving values stay
 * the same no matter how many servings you scale to — only the ingredient
 * amounts and the whole-recipe total scale. Returns null when no
 * ingredient could be matched to the table.
 */
export function estimateNutrition(
  ingredients: Ingredient[],
  servings: number,
): NutritionEstimate | null {
  let kcal = 0, protein = 0, carbs = 0, fat = 0, matched = 0;
  for (const ing of ingredients) {
    const name = ing.name.toLowerCase();
    const entry = NUTRITION_PER_100G.find(([key]) => name.includes(key));
    const grams = measureToGrams(ing.measure);
    if (!entry || grams === null) continue;
    matched += 1;
    const f = grams / 100;
    kcal += entry[1].kcal * f;
    protein += entry[1].protein * f;
    carbs += entry[1].carbs * f;
    fat += entry[1].fat * f;
  }
  if (matched === 0) return null;
  const s = Math.max(1, servings);
  return {
    kcal: Math.round(kcal / s),
    protein_g: Math.round((protein / s) * 10) / 10,
    carbs_g: Math.round((carbs / s) * 10) / 10,
    fat_g: Math.round((fat / s) * 10) / 10,
    matched,
    total: ingredients.length,
  };
}
