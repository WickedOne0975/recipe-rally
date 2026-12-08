// Store-section grouping and rough price estimates, ported verbatim from
// the prototype's server (server/src/actions.ts). Prices are general
// estimates — no store publishes live prices to this app — and are labelled
// as estimates in the UI.

const SECTION_RULES: [string, string][] = [
  ["chicken|beef|pork|salmon|fish|prawn|shrimp|lamb|bacon|sausage|turkey|mince|steak|ham", "Meat & Seafood"],
  ["milk|cheese|butter|cream|egg|yogurt|yoghurt", "Dairy & Eggs"],
  ["bread|bun|tortilla|wrap|bagel|roll", "Bakery"],
  ["onion|garlic|tomato|potato|carrot|pepper|spinach|broccoli|mushroom|lettuce|cucumber|avocado|lemon|lime|apple|banana|herb|parsley|cilantro|coriander|basil|ginger|chilli|chili|vegetable|fruit", "Produce"],
  ["ice cream|frozen|peas", "Frozen"],
  ["flour|sugar|rice|pasta|spaghetti|oil|spice|salt|stock|sauce|can|tin|lentil|bean|chickpea|honey|chocolate|oats|noodle", "Pantry"],
];

export function sectionFor(name: string): string {
  const n = name.toLowerCase();
  for (const [pattern, section] of SECTION_RULES) {
    if (pattern.split("|").some((k) => n.includes(k))) return section;
  }
  return "Pantry";
}

// Rough US grocery price for a typical purchase quantity of the item.
const PRICE_RULES: [string, number][] = [
  ["chicken", 6.5], ["beef", 9.0], ["steak", 12.0], ["pork", 6.0], ["salmon", 10.0],
  ["fish", 8.0], ["prawn", 9.0], ["shrimp", 9.0], ["lamb", 11.0], ["bacon", 5.5],
  ["sausage", 5.0], ["turkey", 7.0], ["mince", 7.0], ["ham", 6.0],
  ["milk", 4.0], ["cheese", 4.5], ["butter", 4.5], ["cream", 3.5], ["egg", 4.0], ["yogurt", 4.0],
  ["bread", 3.0], ["flour", 4.0], ["sugar", 3.5], ["rice", 4.5], ["pasta", 2.0], ["spaghetti", 2.0],
  ["oil", 6.0], ["chocolate", 3.5], ["honey", 6.0],
];

export function priceFor(name: string): number {
  const n = name.toLowerCase();
  for (const [key, price] of PRICE_RULES) if (n.includes(key)) return price;
  return 2.75;
}
