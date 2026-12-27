import { randomBytes, randomUUID } from "node:crypto";
import { q, tx } from "../db";
import type { User } from "../auth";
import { cartHash, loadCart, viewCart } from "./cart";
import { checkDish, checkTotal, clean } from "./guardrails";
import { distanceKm, etaMin, getRestaurant, restaurantOpen, userLocation } from "./catalog";

export const CONFIRMATION_TTL_MIN = 5;

// ---------------------------------------------------------------- preview
export async function previewOrder(user: User, input: { budget?: number }) {
  const { restaurant_id, rows } = await loadCart(user.id);
  if (!restaurant_id || !rows.length) return { ok: false as const, error_code: "CART_EMPTY", message: "The cart is empty." };
  const r = (await getRestaurant(restaurant_id))!;
  if (!restaurantOpen(r)) return { ok: false as const, error_code: "RESTAURANT_CLOSED", message: `${clean(r.name)} is closed right now.` };
  for (const d of rows) {                                   // re-check everything: the profile may have changed
    const blocked = checkDish(user, d);
    if (blocked) return { ok: false as const, error_code: blocked.split(":")[0], message: blocked };
  }
  const cart = await viewCart(user);
  const { warnings, requires_ack } = checkTotal(cart.total, user.budget, input.budget);
  const id = "cnf_" + randomBytes(12).toString("hex");
  const expires = new Date(Date.now() + CONFIRMATION_TTL_MIN * 60_000);
  await q(`INSERT INTO confirmations(id,user_id,cart_hash,total,requires_ack,expires_at) VALUES($1,$2,$3,$4,$5,$6)`,
    [id, user.id, cartHash(restaurant_id, rows), cart.total, requires_ack, expires]);
  return {
    ok: true as const, confirmation_id: id, expires_at: expires.toISOString(),
    restaurant_name: cart.restaurant_name!, items: cart.items, total: cart.total, eta_min: cart.eta_min!,
    warnings, requires_ack,
    message: requires_ack
      ? "Show the user this preview and the warnings. Ask for a clear yes. place_order will also need acknowledge_warnings=true."
      : "Show the user this preview and wait for a clear yes before calling place_order.",
  };
}

// ---------------------------------------------------------------- place
export async function placeOrder(user: User, input: { confirmation_id: string; acknowledge_warnings?: boolean }) {
  const err = (error_code: string, message: string) => ({ ok: false as const, error_code, message });
  return tx(async (qq) => {
    // FOR UPDATE locks the row, so two parallel place_order calls cannot both succeed.
    const c = (await qq<{ id: string; cart_hash: string; total: number; requires_ack: boolean; expires_at: Date; used_at: Date | null }>(
      "SELECT * FROM confirmations WHERE id=$1 AND user_id=$2 FOR UPDATE", [input.confirmation_id, user.id]))[0];
    if (!c) return err("CONFIRMATION_INVALID", "Unknown confirmation_id. Call preview_order first.");
    if (c.used_at) return err("CONFIRMATION_USED", "This confirmation was already used.");
    if (new Date(c.expires_at).getTime() < Date.now()) return err("CONFIRMATION_EXPIRED", "The confirmation expired. Call preview_order again.");

    const { restaurant_id, rows } = await loadCart(user.id, qq);
    if (!restaurant_id || !rows.length) return err("CART_EMPTY", "The cart is empty.");
    if (cartHash(restaurant_id, rows) !== c.cart_hash) return err("CART_CHANGED", "The cart changed after the preview. Call preview_order again.");
    const r = (await getRestaurant(restaurant_id, qq))!;
    if (!restaurantOpen(r)) return err("RESTAURANT_CLOSED", `${clean(r.name)} is closed right now.`);
    for (const d of rows) {
      const blocked = checkDish(user, d);
      if (blocked) return err(blocked.split(":")[0], blocked);
    }
    if (c.requires_ack && !input.acknowledge_warnings) {
      return err("ACK_REQUIRED", "The preview had warnings (over budget or above ₹2,000). Ask the user again, and if they agree call place_order with acknowledge_warnings=true.");
    }

    const total = rows.reduce((s, d) => s + d.price * d.qty, 0);
    const km = distanceKm(await userLocation(user, r), r);
    const eta = etaMin(Math.max(...rows.map((d) => d.prep_min)), km);
    const orderId = "TW-" + randomBytes(4).toString("hex").toUpperCase();
    await qq("INSERT INTO orders(id,user_id,restaurant_id,status,total,eta_min) VALUES($1,$2,$3,'PLACED',$4,$5)",
      [orderId, user.id, restaurant_id, total, eta]);
    for (const d of rows) {
      await qq("INSERT INTO order_items(order_id,dish_id,name,price,qty) VALUES($1,$2,$3,$4,$5)", [orderId, d.id, d.name, d.price, d.qty]);
    }
    await qq("UPDATE confirmations SET used_at=now() WHERE id=$1", [c.id]);
    await qq("DELETE FROM cart_items WHERE user_id=$1", [user.id]);
    await qq("UPDATE carts SET restaurant_id=NULL WHERE user_id=$1", [user.id]);
    return { ok: true as const, order_id: orderId, status: "PLACED", total, eta_min: eta, restaurant_name: clean(r.name), message: "Order placed." };
  });
}

// ---------------------------------------------------------------- simulator
// No background timer (serverless servers sleep). The status is computed from the time since the order was placed.
export const FLOW = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
const stepMs = () => Number(process.env.ORDER_STEP_SECONDS ?? 20) * 1000;

export function simulate(status: string, placedAt: Date, now = Date.now()): string {
  if (status === "CANCELLED") return status;
  const idx = Math.min(FLOW.length - 1, Math.floor((now - new Date(placedAt).getTime()) / stepMs()));
  return FLOW[idx];
}

type OrderRow = { id: string; restaurant_id: string; status: string; total: number; eta_min: number; placed_at: Date };

async function advance(o: OrderRow): Promise<OrderRow> {
  const s = simulate(o.status, o.placed_at);
  if (s !== o.status) await q("UPDATE orders SET status=$2 WHERE id=$1", [o.id, s]);
  return { ...o, status: s };
}

export async function trackOrder(user: User, input: { order_id?: string }) {
  const rows = input.order_id
    ? await q<OrderRow>("SELECT * FROM orders WHERE id=$1 AND user_id=$2", [input.order_id, user.id])   // user_id check = isolation
    : await q<OrderRow>("SELECT * FROM orders WHERE user_id=$1 ORDER BY placed_at DESC LIMIT 1", [user.id]);
  if (!rows[0]) return { ok: false as const, error_code: "ORDER_NOT_FOUND", message: "No such order." };
  const o = await advance(rows[0]);
  const items = await q<{ name: string; qty: number; price: number }>("SELECT name,qty,price FROM order_items WHERE order_id=$1", [o.id]);
  const r = await getRestaurant(o.restaurant_id);
  const elapsed = Math.floor((Date.now() - new Date(o.placed_at).getTime()) / stepMs());
  return {
    ok: true as const, order_id: o.id, status: o.status, restaurant_name: clean(r?.name), total: o.total,
    eta_min: o.eta_min, step: Math.min(elapsed, 4) + 1, steps: FLOW.length,
    items: items.map((i) => ({ name: clean(i.name), qty: i.qty, price: i.price })),
    message: `Order ${o.id} is ${o.status}.`,
  };
}

export async function cancelOrder(user: User, input: { order_id: string }) {
  const rows = await q<OrderRow>("SELECT * FROM orders WHERE id=$1 AND user_id=$2", [input.order_id, user.id]);
  if (!rows[0]) return { ok: false as const, error_code: "ORDER_NOT_FOUND", message: "No such order." };
  const o = await advance(rows[0]);
  if (o.status !== "PLACED" && o.status !== "ACCEPTED") {
    return { ok: false as const, error_code: "NOT_CANCELLABLE", message: `Order is ${o.status}; it can only be cancelled while PLACED or ACCEPTED.` };
  }
  await q("UPDATE orders SET status='CANCELLED' WHERE id=$1", [o.id]);
  return { ok: true as const, order_id: o.id, status: "CANCELLED", message: "Order cancelled." };
}

export const newId = () => randomUUID();
