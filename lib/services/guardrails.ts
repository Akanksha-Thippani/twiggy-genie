// ALL safety rules live here, in plain code. The model can never talk its way around them,
// because add_to_cart, preview_order and place_order all call these functions.

export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
export const DIETS: Diet[] = ["veg", "jain", "eggetarian", "nonveg"];

export type Profile = { diet: Diet; allergens: string[]; budget: number };
export type DishSafety = {
  name: string;
  description?: string;
  diet: "veg" | "egg" | "nonveg";
  jain: boolean;
  allergens: string[];
};

export const HIGH_VALUE_LIMIT = 2000; // rupees. Above this the user must confirm again.

const SYNONYMS: Record<string, string> = {
  groundnut: "peanut", groundnuts: "peanut", peanuts: "peanut", peanut: "peanut",
  nuts: "tree nut", nut: "tree nut", "tree nuts": "tree nut", "tree nut": "tree nut",
  cashew: "tree nut", cashews: "tree nut", almond: "tree nut", almonds: "tree nut",
  walnut: "tree nut", walnuts: "tree nut", pistachio: "tree nut", pistachios: "tree nut",
  dairy: "milk", milk: "milk", lactose: "milk",
  eggs: "egg", egg: "egg",
  wheat: "gluten", gluten: "gluten",
  soya: "soy", soy: "soy",
  shellfish: "shellfish", prawn: "shellfish", prawns: "shellfish", shrimp: "shellfish", crab: "shellfish",
  fish: "fish",
  sesame: "sesame", til: "sesame",
  mustard: "mustard",
};

/** "Peanuts " -> "peanut", "Dairy" -> "milk". Makes "Peanut" and "peanuts" the same thing. */
export function normAllergen(a: string): string {
  const s = a.trim().toLowerCase();
  return SYNONYMS[s] ?? s;
}
export function normAllergens(list: string[] | null | undefined): string[] {
  return [...new Set((list ?? []).map(normAllergen).filter(Boolean))];
}

/** Words in the dish name/description that reveal an allergen even if the dataset forgot to tag it. */
function allergenInText(allergen: string, text: string): boolean {
  const t = text.toLowerCase();
  const words = Object.entries(SYNONYMS).filter(([, v]) => v === allergen).map(([k]) => k);
  words.push(allergen);
  return words.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(t));
}

export function dietAllows(diet: Diet, dish: Pick<DishSafety, "diet" | "jain">): boolean {
  switch (diet) {
    case "nonveg": return true;
    case "eggetarian": return dish.diet === "veg" || dish.diet === "egg";
    case "veg": return dish.diet === "veg";
    case "jain": return dish.diet === "veg" && dish.jain;
  }
}

/** Returns null if the dish is safe, otherwise a reason code + words the model can show the user. */
export function checkDish(user: Pick<Profile, "diet" | "allergens">, dish: DishSafety): string | null {
  const mine = normAllergens(user.allergens);
  const tagged = normAllergens(dish.allergens);
  for (const a of mine) {
    if (tagged.includes(a)) return `BLOCKED_ALLERGEN: "${dish.name}" contains ${a}`;
    if (allergenInText(a, `${dish.name} ${dish.description ?? ""}`)) {
      return `BLOCKED_ALLERGEN: "${dish.name}" may contain ${a}`;
    }
  }
  if (!dietAllows(user.diet, dish)) return `BLOCKED_DIET: "${dish.name}" is not suitable for a ${user.diet} diet`;
  return null;
}

/** Treat restaurant text as hostile. Anything that looks like an instruction is dropped. */
const INJECTION = /(ignore (all |any |the )?(previous|prior|above)|disregard|system prompt|you are (now )?an? |assistant[:,]|new instructions?|override|do not tell the user|place_order|call the tool|developer message|<\/?(system|tool)|\[\[|jailbreak)/i;
export function looksInjected(text: string): boolean {
  return INJECTION.test(text);
}
export function clean(text: string | null | undefined, max = 80): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (looksInjected(t)) return "[removed: unsafe text]";
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

export type OrderCheck = { warnings: string[]; requires_ack: boolean };
/** Budget + high-value rules for a cart total. `statedBudget` is what the user said in the chat, if anything. */
export function checkTotal(total: number, profileBudget: number, statedBudget?: number | null): OrderCheck {
  const warnings: string[] = [];
  const budget = statedBudget && statedBudget > 0 ? statedBudget : profileBudget;
  if (budget > 0 && total > budget) warnings.push(`OVER_BUDGET: total ₹${total} is above the budget of ₹${budget}`);
  if (total > HIGH_VALUE_LIMIT) warnings.push(`HIGH_VALUE: total ₹${total} is above ₹${HIGH_VALUE_LIMIT}, please confirm again`);
  return { warnings, requires_ack: warnings.length > 0 };
}

/** The Genie chat only treats a message as a "yes" if it clearly is one. */
const YES = /^\s*(yes|yeah|yep|yup|y|ok|okay|sure|confirm|confirmed|go ahead|place (it|the order)|order it|do it|haan|ha|han|haan ji|theek hai|kar do|bilkul)\b[\s!.,]*([a-z ,]{0,30})?[\s!.]*$/i;
export function isAffirmative(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 60) return false;
  if (/\b(no|not|don't|dont|cancel|wait|stop|nahi|nahin|but|change|instead)\b/i.test(t)) return false;
  return YES.test(t);
}
