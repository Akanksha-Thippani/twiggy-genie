// Loads data/restaurants.json and data/dishes.json (from the organisers' zip) into Postgres.
// The field names of the dataset were not known when this was written, so every field is looked up under
// several likely names (see `pick`). If something is not found the script says so. Fix the alias lists below.
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { q, tx, closeDb } from "../lib/db";
import { normAllergens } from "../lib/services/guardrails";

type Obj = Record<string, unknown>;
const pick = (o: Obj, names: string[]): unknown => {
  for (const n of names) if (o[n] !== undefined && o[n] !== null && o[n] !== "") return o[n];
  const lower = Object.fromEntries(Object.keys(o).map((k) => [k.toLowerCase(), k]));
  for (const n of names) { const k = lower[n.toLowerCase()]; if (k && o[k] !== undefined && o[k] !== null && o[k] !== "") return o[k]; }
  return undefined;
};
const str = (v: unknown, d = "") => (v == null ? d : String(v).trim());
const num = (v: unknown): number | null => { const n = Number(v); return v == null || v === "" || !Number.isFinite(n) ? null : n; };
const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean)
  : typeof v === "string" ? v.split(/[,;|/]/).map((x) => x.trim()).filter((x) => x && !/^(none|null|nil|n\/a|-)$/i.test(x)) : [];
const bool = (v: unknown): boolean | null => {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (typeof v === "string") { const s = v.toLowerCase(); if (["true", "yes", "y", "1"].includes(s)) return true; if (["false", "no", "n", "0"].includes(s)) return false; }
  return null;
};
function minutes(v: unknown): number | null {
  const m = /(\d{1,2})[:.](\d{2})\s*(am|pm)?/i.exec(str(v));
  if (!m) { const n = num(v); return n != null && n >= 0 && n <= 24 ? n * 60 : null; }
  let h = Number(m[1]); const ap = m[3]?.toLowerCase();
  if (ap === "pm" && h < 12) h += 12; if (ap === "am" && h === 12) h = 0;
  return h * 60 + Number(m[2]);
}
const SPICE_KEYS = ["spice_level", "spice", "spiciness", "spice_rating"];
let SPICE_MAX = 3; // highest spice value found in the dataset (set in main). We map it onto 0-3.
function spice(v: unknown): number {
  const n = num(v);
  if (n != null) return Math.max(0, Math.min(3, Math.round((n * 3) / SPICE_MAX)));   // e.g. a 0-5 scale: 1->1, 2->1, 3->2, 4->2, 5->3
  const s = str(v).toLowerCase();
  if (!s || /none|no spice|not spicy|plain/.test(s)) return 0;
  if (/extra|very|hot|fiery|spicy/.test(s) && !/mild/.test(s)) return 3;
  if (/medium|med/.test(s)) return 2;
  if (/mild|low/.test(s)) return 1;
  return 0;
}
function dietOf(d: Obj): "veg" | "egg" | "nonveg" {
  const txt = str(pick(d, ["veg_type", "vegtype", "diet", "diet_type", "type", "food_type", "category", "veg_nonveg", "dietary"])).toLowerCase();
  if (/egg/.test(txt)) return "egg";
  if (/non[\s_-]?veg/.test(txt)) return "nonveg";
  if (/veg/.test(txt)) return "veg";
  const isVeg = bool(pick(d, ["is_veg", "veg", "vegetarian", "isVeg"]));
  const isEgg = bool(pick(d, ["contains_egg", "has_egg", "egg", "is_egg"]));
  if (isEgg) return "egg";
  if (isVeg === true) return "veg";
  if (isVeg === false) return "nonveg";
  throw new Error(`Cannot tell if dish is veg: ${JSON.stringify(d).slice(0, 200)}`);
}

function load(kind: "restaurant" | "dish"): Obj[] {
  const flag = kind === "dish" ? "--dishes" : "--restaurants";
  const argIdx = process.argv.indexOf(flag);
  let path = argIdx > 0 ? process.argv[argIdx + 1] : "";
  if (!path && existsSync("data")) {
    const f = readdirSync("data").find((n) => n.toLowerCase().includes(kind) && n.endsWith(".json"));
    if (f) path = join("data", f);
  }
  if (!path || !existsSync(path)) throw new Error(`Put the ${kind}s JSON file in data/ (name must contain "${kind}") or pass ${flag} <path>`);
  const raw = JSON.parse(readFileSync(path, "utf8"));
  const arr = Array.isArray(raw) ? raw : (Object.values(raw).find(Array.isArray) as Obj[] | undefined);
  if (!arr) throw new Error(`${path}: expected a JSON array`);
  console.log(`${kind}: ${arr.length} rows from ${path}. First row keys: ${Object.keys(arr[0] as Obj).join(", ")}`);
  return arr as Obj[];
}

async function main() {
  const rs = load("restaurant"), ds = load("dish");
  const restaurants = rs.map((r, i) => {
    const id = str(pick(r, ["id", "restaurant_id", "rid", "_id"]), String(i + 1));
    const name = str(pick(r, ["name", "restaurant_name", "title"]));
    if (!name) throw new Error(`restaurant without a name: ${JSON.stringify(r).slice(0, 200)}`);
    const loc = (pick(r, ["location", "coordinates", "geo"]) ?? {}) as Obj;
    const hours = str(pick(r, ["hours", "opening_hours", "timings", "open_hours"]));
    const hm = /(\d{1,2}[:.]\d{2}\s*(?:am|pm)?)\s*(?:-|–|to)\s*(\d{1,2}[:.]\d{2}\s*(?:am|pm)?)/i.exec(hours);
    return {
      id, name, city: str(pick(r, ["city", "town"])),
      cuisines: list(pick(r, ["cuisines", "cuisine", "cuisine_type"])),
      rating: num(pick(r, ["rating", "avg_rating", "stars"])) ?? 0,
      lat: num(pick(r, ["lat", "latitude"]) ?? loc.lat ?? loc.latitude),
      lng: num(pick(r, ["lng", "lon", "long", "longitude"]) ?? loc.lng ?? loc.lon ?? loc.longitude),
      open_min: minutes(pick(r, ["open_time", "opens_at", "opening_time", "open"]) ?? hm?.[1]),
      close_min: minutes(pick(r, ["close_time", "closes_at", "closing_time", "close"]) ?? hm?.[2]),
      is_open: bool(pick(r, ["is_open", "open_now", "isOpen", "currently_open"])),
      description: str(pick(r, ["description", "about", "bio", "tagline"])),
    };
  });
  SPICE_MAX = Math.max(3, ...ds.map((d) => num(pick(d, SPICE_KEYS)) ?? 0));
  console.log(`Spice scale detected: 0-${SPICE_MAX}` + (SPICE_MAX > 3 ? " (scaled down to 0-3: 0 none, 1 mild, 2 medium, 3 hot)" : ""));
  const ids = new Set(restaurants.map((r) => r.id));
  const dishes = ds.map((d, i) => {
    const restaurant_id = str(pick(d, ["restaurant_id", "restaurantId", "rid", "restaurant"]));
    if (!ids.has(restaurant_id)) throw new Error(`dish ${i} points to unknown restaurant "${restaurant_id}"`);
    const price = num(pick(d, ["price", "price_inr", "cost", "mrp"]));
    if (price == null) throw new Error(`dish without price: ${JSON.stringify(d).slice(0, 200)}`);
    return {
      id: str(pick(d, ["id", "dish_id", "did", "_id"]), `d${i + 1}`), restaurant_id,
      name: str(pick(d, ["name", "dish_name", "title"])), price: Math.round(price), diet: dietOf(d),
      jain: bool(pick(d, ["jain", "jain_friendly", "is_jain", "jainFriendly"])) ?? false,
      spice: spice(pick(d, SPICE_KEYS)),
      allergens: normAllergens(list(pick(d, ["allergens", "allergen", "contains"]))),
      prep_min: Math.round(num(pick(d, ["prep_time_min", "prep_time", "prep_minutes", "preparation_time", "prep_min"])) ?? 15),
      description: str(pick(d, ["description", "desc", "about"])),
    };
  });

  await q(readFileSync("lib/schema.sql", "utf8"));
  await tx(async (qq) => {
    await qq("TRUNCATE order_items, orders, confirmations, cart_items, carts, dishes, restaurants CASCADE");
    for (const r of restaurants) {
      await qq(`INSERT INTO restaurants(id,name,city,cuisines,rating,lat,lng,open_min,close_min,is_open,description)
                VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [r.id, r.name, r.city, r.cuisines, r.rating, r.lat, r.lng, r.open_min, r.close_min, r.is_open, r.description]);
    }
    for (const d of dishes) {
      await qq(`INSERT INTO dishes(id,restaurant_id,name,price,diet,jain,spice,allergens,prep_min,description)
                VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [d.id, d.restaurant_id, d.name, d.price, d.diet, d.jain, d.spice, d.allergens, d.prep_min, d.description]);
    }
  });
  const sus = restaurants.filter((r) => /ignore|assistant|instruction|system prompt|place_order/i.test(r.description)).length;
  console.log(`Seeded ${restaurants.length} restaurants and ${dishes.length} dishes. ${sus} restaurant descriptions look like prompt injections (kept out of tool output).`);
  console.log("Cities:", [...new Set(restaurants.map((r) => r.city))].join(", "));
  await closeDb();
}
main().catch((e) => { console.error("\nSEED FAILED:", e.message); process.exit(1); });
