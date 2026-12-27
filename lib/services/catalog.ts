import { q, type Q } from "../db";
import type { User } from "../auth";
import { cityCentre } from "../auth";
import { haversineKm, isOpenNow, travelMin } from "../util";
import { checkDish, clean, normAllergens, type DishSafety } from "./guardrails";

export type RestaurantRow = {
  id: string; name: string; city: string; cuisines: string[]; rating: number;
  lat: number | null; lng: number | null; open_min: number | null; close_min: number | null; is_open: boolean | null;
};
export type DishRow = DishSafety & {
  id: string; restaurant_id: string; price: number; spice: number; prep_min: number;
};

export const R_COLS = "id,name,city,cuisines,rating,lat,lng,open_min,close_min,is_open";

export async function getRestaurant(id: string, qq: Q = q): Promise<RestaurantRow | null> {
  return (await qq<RestaurantRow>(`SELECT ${R_COLS} FROM restaurants WHERE id=$1`, [id]))[0] ?? null;
}

/** Where the user is. Falls back to the centre of their city, then to "right next to the restaurant". */
export async function userLocation(user: User, fallback?: { lat: number | null; lng: number | null }) {
  if (user.lat != null && user.lng != null) return { lat: user.lat, lng: user.lng };
  const c = user.city ? await cityCentre(user.city) : null;
  if (c) return c;
  if (fallback?.lat != null && fallback.lng != null) return { lat: fallback.lat, lng: fallback.lng };
  return null;
}

export function distanceKm(loc: { lat: number; lng: number } | null, r: RestaurantRow): number {
  if (!loc || r.lat == null || r.lng == null) return 0;
  return Math.round(haversineKm(loc.lat, loc.lng, r.lat, r.lng) * 10) / 10;
}
/** ETA = preparation time + distance-based travel time. */
export function etaMin(prepMin: number, km: number): number {
  return Math.round(prepMin + travelMin(km));
}

export function restaurantOpen(r: RestaurantRow): boolean {
  return isOpenNow(r);
}

export const publicDish = (d: DishRow, km: number) => ({
  dish_id: d.id,
  name: clean(d.name),
  price: d.price,
  veg: d.diet === "veg",
  diet: d.diet,
  jain_friendly: d.jain,
  spice_level: d.spice,
  prep_min: d.prep_min,
  eta_min: etaMin(d.prep_min, km),
});

// ---------------------------------------------------------------- search
export type SearchInput = {
  query?: string; cuisine?: string; veg_only?: boolean; max_price?: number; min_rating?: number;
  max_eta_min?: number; min_spice?: number; max_spice?: number; city?: string;
  include_closed?: boolean; limit?: number;
};

export async function searchRestaurants(user: User, f: SearchInput) {
  const city = f.city ?? user.city;
  const rs = await q<RestaurantRow>(
    `SELECT ${R_COLS} FROM restaurants WHERE ($1 = '' OR lower(city)=lower($1)) AND rating >= $2`,
    [city, f.min_rating ?? 0]);
  if (!rs.length) return { restaurants: [], hidden_by_safety: 0, note: city ? `No restaurants found in ${city}` : "No restaurants" };
  const dishes = await q<DishRow>(
    `SELECT id,restaurant_id,name,price,diet,jain,spice,allergens,prep_min,description FROM dishes WHERE restaurant_id = ANY($1)`,
    [rs.map((r) => r.id)]);
  const byRest = new Map<string, DishRow[]>();
  for (const d of dishes) (byRest.get(d.restaurant_id) ?? byRest.set(d.restaurant_id, []).get(d.restaurant_id)!).push(d);

  const loc = await userLocation(user);
  const tokens = (f.query ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1);
  const cuisine = f.cuisine?.toLowerCase();
  let hidden = 0;
  const out = [];

  for (const r of rs) {
    const open = restaurantOpen(r);
    if (!open && !f.include_closed) continue;
    if (cuisine && !r.cuisines.some((c) => c.toLowerCase().includes(cuisine))) continue;
    const km = distanceKm(loc, r);
    const matches = [];
    for (const d of byRest.get(r.id) ?? []) {
      if (checkDish(user, d)) { hidden++; continue; }          // GUARDRAIL: unsafe dishes never leave the server
      if (f.veg_only && d.diet !== "veg") continue;
      if (f.max_price != null && d.price > f.max_price) continue;
      if (f.min_spice != null && d.spice < f.min_spice) continue;
      if (f.max_spice != null && d.spice > f.max_spice) continue;
      if (f.max_eta_min != null && etaMin(d.prep_min, km) > f.max_eta_min) continue;
      if (tokens.length) {
        const hay = `${d.name} ${r.name} ${r.cuisines.join(" ")}`.toLowerCase();
        if (!tokens.every((t) => hay.includes(t))) continue;
      }
      matches.push(d);
    }
    if (!matches.length) continue;
    matches.sort((a, b) => etaMin(a.prep_min, km) - etaMin(b.prep_min, km) || a.price - b.price);
    out.push({
      restaurant_id: r.id, name: clean(r.name), city: r.city, cuisines: r.cuisines.map((c) => clean(c, 30)),
      rating: r.rating, open, distance_km: km,
      eta_min: Math.min(...matches.map((m) => etaMin(m.prep_min, km))),
      matching_dishes: matches.slice(0, 4).map((d) => publicDish(d, km)),
    });
  }
  out.sort((a, b) => b.rating - a.rating || a.eta_min - b.eta_min);
  return { restaurants: out.slice(0, Math.min(f.limit ?? 6, 10)), hidden_by_safety: hidden, note: "" };
}

export async function getMenu(user: User, restaurantId: string) {
  const r = await getRestaurant(restaurantId);
  if (!r) return { ok: false as const, error: "RESTAURANT_NOT_FOUND" };
  const dishes = await q<DishRow>(
    `SELECT id,restaurant_id,name,price,diet,jain,spice,allergens,prep_min,description FROM dishes WHERE restaurant_id=$1 ORDER BY name`, [r.id]);
  const loc = await userLocation(user, r);
  const km = distanceKm(loc, r);
  const safe = dishes.filter((d) => !checkDish(user, d));
  return {
    ok: true as const,
    restaurant: { restaurant_id: r.id, name: clean(r.name), cuisines: r.cuisines.map((c) => clean(c, 30)), rating: r.rating, open: restaurantOpen(r), distance_km: km },
    dishes: safe.map((d) => publicDish(d, km)),
    hidden_by_safety: dishes.length - safe.length,
  };
}

export { normAllergens };
