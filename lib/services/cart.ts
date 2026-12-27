import { createHash } from "node:crypto";
import { q, tx, type Q } from "../db";
import type { User } from "../auth";
import { checkDish, clean } from "./guardrails";
import { distanceKm, etaMin, getRestaurant, restaurantOpen, userLocation, type DishRow } from "./catalog";

export type CartView = {
  restaurant_id: string | null; restaurant_name: string | null; open: boolean;
  items: { dish_id: string; name: string; qty: number; price: number; line_total: number }[];
  total: number; eta_min: number | null;
};

type CartRow = DishRow & { qty: number };

export async function loadCart(userId: number, qq: Q = q): Promise<{ restaurant_id: string | null; rows: CartRow[] }> {
  const c = (await qq<{ restaurant_id: string | null }>("SELECT restaurant_id FROM carts WHERE user_id=$1", [userId]))[0];
  if (!c?.restaurant_id) return { restaurant_id: null, rows: [] };
  const rows = await qq<CartRow>(
    `SELECT d.id,d.restaurant_id,d.name,d.price,d.diet,d.jain,d.spice,d.allergens,d.prep_min,d.description,ci.qty
     FROM cart_items ci JOIN dishes d ON d.id=ci.dish_id WHERE ci.user_id=$1 ORDER BY d.name`, [userId]);
  return { restaurant_id: c.restaurant_id, rows };
}

export function cartHash(restaurantId: string, rows: CartRow[]): string {
  const s = restaurantId + "|" + rows.map((r) => `${r.id}:${r.qty}:${r.price}`).sort().join(",");
  return createHash("sha256").update(s).digest("hex");
}

export async function viewCart(user: User, qq: Q = q): Promise<CartView> {
  const { restaurant_id, rows } = await loadCart(user.id, qq);
  if (!restaurant_id || !rows.length) {
    return { restaurant_id: null, restaurant_name: null, open: true, items: [], total: 0, eta_min: null };
  }
  const r = (await getRestaurant(restaurant_id, qq))!;
  const km = distanceKm(await userLocation(user, r), r);
  const items = rows.map((d) => ({ dish_id: d.id, name: clean(d.name), qty: d.qty, price: d.price, line_total: d.price * d.qty }));
  return {
    restaurant_id, restaurant_name: clean(r.name), open: restaurantOpen(r), items,
    total: items.reduce((s, i) => s + i.line_total, 0),
    eta_min: etaMin(Math.max(...rows.map((d) => d.prep_min)), km),
  };
}

export type AddInput = { dish_id: string; qty?: number; mode?: "add" | "set"; replace_cart?: boolean };
export type CartResult = { ok: boolean; error_code?: string; message: string; cart: CartView };

/** mode "add" adds qty more; mode "set" sets the exact quantity (0 removes the dish). */
export async function addToCart(user: User, input: AddInput): Promise<CartResult> {
  const qty = Math.trunc(input.qty ?? 1);
  const mode = input.mode ?? "add";
  const fail = async (error_code: string, message: string): Promise<CartResult> =>
    ({ ok: false, error_code, message, cart: await viewCart(user) });

  if (!Number.isFinite(qty) || qty < 0 || qty > 20) return fail("BAD_QTY", "qty must be between 0 and 20");
  const dish = (await q<DishRow>(
    `SELECT id,restaurant_id,name,price,diet,jain,spice,allergens,prep_min,description FROM dishes WHERE id=$1`, [input.dish_id]))[0];
  if (!dish) return fail("DISH_NOT_FOUND", "No such dish. Use a dish_id from search_restaurants or get_menu.");

  if (qty > 0 || mode === "add") {
    const blocked = checkDish(user, dish);                      // GUARDRAIL 1: allergen + diet
    if (blocked) return fail(blocked.split(":")[0], blocked);
    const r = (await getRestaurant(dish.restaurant_id))!;
    if (!restaurantOpen(r)) return fail("RESTAURANT_CLOSED", `${clean(r.name)} is closed right now`);
  }

  return tx(async (qq) => {
    const cur = (await qq<{ restaurant_id: string | null }>("SELECT restaurant_id FROM carts WHERE user_id=$1 FOR UPDATE", [user.id]))[0];
    if (!cur) await qq("INSERT INTO carts(user_id) VALUES($1) ON CONFLICT DO NOTHING", [user.id]);
    const count = (await qq<{ n: string }>("SELECT count(*) AS n FROM cart_items WHERE user_id=$1", [user.id]))[0].n;
    if (cur?.restaurant_id && cur.restaurant_id !== dish.restaurant_id && Number(count) > 0) {
      if (!input.replace_cart) {
        return { ok: false, error_code: "DIFFERENT_RESTAURANT",
          message: "The cart has dishes from another restaurant. Ask the user, then call again with replace_cart=true to start a new cart.",
          cart: await viewCart(user, qq) };
      }
      await qq("DELETE FROM cart_items WHERE user_id=$1", [user.id]);
    }
    const existing = (await qq<{ qty: number }>("SELECT qty FROM cart_items WHERE user_id=$1 AND dish_id=$2", [user.id, dish.id]))[0];
    const newQty = mode === "set" ? qty : Math.min(20, (existing?.qty ?? 0) + qty);
    if (newQty <= 0) {
      await qq("DELETE FROM cart_items WHERE user_id=$1 AND dish_id=$2", [user.id, dish.id]);
    } else {
      await qq(`INSERT INTO cart_items(user_id,dish_id,qty) VALUES($1,$2,$3)
                ON CONFLICT (user_id,dish_id) DO UPDATE SET qty=EXCLUDED.qty`, [user.id, dish.id, newQty]);
      await qq("UPDATE carts SET restaurant_id=$2, updated_at=now() WHERE user_id=$1", [user.id, dish.restaurant_id]);
    }
    const left = (await qq<{ n: string }>("SELECT count(*) AS n FROM cart_items WHERE user_id=$1", [user.id]))[0].n;
    if (Number(left) === 0) await qq("UPDATE carts SET restaurant_id=NULL WHERE user_id=$1", [user.id]);
    return { ok: true, message: newQty > 0 ? `${clean(dish.name)} x${newQty} is in the cart` : `${clean(dish.name)} removed`, cart: await viewCart(user, qq) };
  });
}

export async function clearCart(user: User): Promise<CartView> {
  await q("DELETE FROM cart_items WHERE user_id=$1", [user.id]);
  await q("UPDATE carts SET restaurant_id=NULL WHERE user_id=$1", [user.id]);
  return viewCart(user);
}
