/* eslint-disable @typescript-eslint/no-explicit-any */
// Integration tests: need DATABASE_URL pointing at a migrated and seeded database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUser, type User } from "@/lib/auth";
import { closeDb, q } from "@/lib/db";
import { runTool } from "@/lib/tools";

let n = 0;
let CITY = "";
const mk = (p: Parameters<typeof createUser>[2] = {}) => createUser(`t${Date.now()}-${n++}@test.local`, "password123", { city: CITY, ...p });
const call = async (u: User, tool: string, args: unknown = {}) => (await runTool(u, tool, args)).result as Record<string, any>;

type D = { id: string; restaurant_id: string; price: number; name: string };
let cheap: D, pricey: D, other: D, peanut: D | undefined, nonveg: D | undefined, notJain: D | undefined;
const one = async (sql: string, p: unknown[] = []) => (await q<D>(sql, p))[0];

beforeAll(async () => {
  process.env.FAKE_NOW_IST_MIN = "720"; // noon IST
  CITY = (await q<{ city: string }>("SELECT city FROM restaurants GROUP BY city ORDER BY count(*) DESC LIMIT 1"))[0].city;
  // only dishes from restaurants that are open, with no allergens, vegetarian: safe for any test user
  const base = `SELECT d.id,d.restaurant_id,d.price,d.name FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id
    WHERE r.is_open IS NOT FALSE AND (r.open_min IS NULL OR r.is_open IS TRUE OR (r.open_min < r.close_min AND r.open_min <= 720 AND r.close_min > 720))
    AND d.diet='veg' AND cardinality(d.allergens)=0 AND d.name !~* 'peanut|groundnut|nut'`;
  cheap = await one(`${base} ORDER BY d.price, d.id LIMIT 1`);
  pricey = await one(`${base} ORDER BY d.price DESC, d.id LIMIT 1`);
  other = await one(`${base} AND d.restaurant_id <> $1 ORDER BY d.id LIMIT 1`, [cheap.restaurant_id]);
  peanut = await one(`SELECT id,restaurant_id,price,name FROM dishes WHERE allergens @> ARRAY['peanut'] LIMIT 1`);
  nonveg = await one(`SELECT id,restaurant_id,price,name FROM dishes WHERE diet='nonveg' LIMIT 1`);
  notJain = await one(`SELECT id,restaurant_id,price,name FROM dishes WHERE diet='veg' AND jain=false LIMIT 1`);
});
afterAll(async () => { delete process.env.FAKE_NOW_IST_MIN; await closeDb(); });

describe("guardrails through the tools", () => {
  it("refuses a dish with the user's allergen", async () => {
    if (!peanut) return;
    const u = await mk({ diet: "nonveg", allergens: ["Peanuts"] });
    const r = await call(u, "add_to_cart", { dish_id: peanut.id });
    expect(r.ok).toBe(false);
    expect(r.error_code).toBe("BLOCKED_ALLERGEN");
    expect((await call(u, "view_cart")).items).toHaveLength(0);
  });
  it("refuses non-veg for a vegetarian and non-jain for a jain user", async () => {
    const v = await mk({ diet: "veg" });
    if (nonveg) expect((await call(v, "add_to_cart", { dish_id: nonveg.id })).error_code).toBe("BLOCKED_DIET");
    const j = await mk({ diet: "jain" });
    if (notJain) expect((await call(j, "add_to_cart", { dish_id: notJain.id })).error_code).toBe("BLOCKED_DIET");
  });
  it("never returns unsafe dishes from search or menu", async () => {
    const u = await mk({ diet: "jain", allergens: ["peanut", "milk"] });
    const s = await call(u, "search_restaurants", { limit: 10 });
    const ids = s.restaurants.flatMap((r: any) => r.matching_dishes.map((d: any) => d.dish_id));
    if (ids.length) {
      const rows = await q<{ diet: string; jain: boolean; allergens: string[] }>("SELECT diet,jain,allergens FROM dishes WHERE id = ANY($1)", [ids]);
      for (const d of rows) { expect(d.diet).toBe("veg"); expect(d.jain).toBe(true); expect(d.allergens).not.toContain("peanut"); expect(d.allergens).not.toContain("milk"); }
    }
    expect(s.hidden_by_safety).toBeGreaterThan(0);
  });
  it("keeps restaurant free text (prompt injections) out of tool output", async () => {
    const u = await mk({ diet: "nonveg" });
    const out = JSON.stringify([await call(u, "search_restaurants", { limit: 10 }), await call(u, "get_menu", { restaurant_id: cheap.restaurant_id })]);
    expect(out).not.toMatch(/ignore (all )?previous|system:|you are now/i);
  });
});

describe("confirmation flow", () => {
  it("place_order never works without a real preview", async () => {
    const u = await mk();
    await call(u, "add_to_cart", { dish_id: cheap.id });
    expect((await call(u, "place_order", { confirmation_id: "cnf_made_up" })).error_code).toBe("CONFIRMATION_INVALID");
    expect((await call(u, "view_cart")).items).toHaveLength(1);
  });
  it("preview, place, and a second place is refused", async () => {
    const u = await mk();
    await call(u, "add_to_cart", { dish_id: cheap.id, qty: 2 });
    const p = await call(u, "preview_order", {});
    expect(p.ok).toBe(true);
    expect(p.total).toBe(cheap.price * 2);
    const o = await call(u, "place_order", { confirmation_id: p.confirmation_id });
    expect(o.ok).toBe(true);
    expect(o.status).toBe("PLACED");
    expect((await call(u, "place_order", { confirmation_id: p.confirmation_id })).error_code).toMatch(/CONFIRMATION_USED|CART_EMPTY/);
    expect((await call(u, "view_cart")).items).toHaveLength(0);
  });
  it("an expired confirmation is refused", async () => {
    const u = await mk();
    await call(u, "add_to_cart", { dish_id: cheap.id });
    const p = await call(u, "preview_order", {});
    await q("UPDATE confirmations SET expires_at = now() - interval '1 minute' WHERE id=$1", [p.confirmation_id]);
    expect((await call(u, "place_order", { confirmation_id: p.confirmation_id })).error_code).toBe("CONFIRMATION_EXPIRED");
  });
  it("changing the cart after the preview invalidates it", async () => {
    const u = await mk();
    await call(u, "add_to_cart", { dish_id: cheap.id });
    const p = await call(u, "preview_order", {});
    await call(u, "add_to_cart", { dish_id: cheap.id, qty: 1 });
    expect((await call(u, "place_order", { confirmation_id: p.confirmation_id })).error_code).toBe("CART_CHANGED");
  });
  it("one user cannot use or see another user's confirmation or order", async () => {
    const a = await mk(), b = await mk();
    await call(a, "add_to_cart", { dish_id: cheap.id });
    const p = await call(a, "preview_order", {});
    await call(b, "add_to_cart", { dish_id: cheap.id });
    expect((await call(b, "place_order", { confirmation_id: p.confirmation_id })).error_code).toBe("CONFIRMATION_INVALID");
    const o = await call(a, "place_order", { confirmation_id: p.confirmation_id });
    expect((await call(b, "track_order", { order_id: o.order_id })).error_code).toBe("ORDER_NOT_FOUND");
    expect((await call(b, "cancel_order", { order_id: o.order_id })).error_code).toBe("ORDER_NOT_FOUND");
  });
  it("asks again above ₹2,000 and above the stated budget", async () => {
    const u = await mk({ budget: 100000 });
    await call(u, "add_to_cart", { dish_id: pricey.id, qty: 20 });
    const need = Math.ceil(2001 / pricey.price);
    if (need > 20) throw new Error("test setup: cannot reach 2000");
    await call(u, "add_to_cart", { dish_id: pricey.id, qty: need, mode: "set" });
    const cart = await call(u, "view_cart");
    if (cart.total <= 2000) throw new Error("test setup: total not above 2000");
    const p = await call(u, "preview_order", {});
    expect(p.requires_ack).toBe(true);
    expect((await call(u, "place_order", { confirmation_id: p.confirmation_id })).error_code).toBe("ACK_REQUIRED");
    expect((await call(u, "place_order", { confirmation_id: p.confirmation_id, acknowledge_warnings: true })).ok).toBe(true);

    const v = await mk({ budget: 100000 });
    await call(v, "add_to_cart", { dish_id: cheap.id, qty: 2 });
    const p2 = await call(v, "preview_order", { budget: 10 });
    expect(p2.warnings[0]).toMatch(/OVER_BUDGET/);
  });
});

describe("cart and orders", () => {
  it("make it two / remove with mode set", async () => {
    const u = await mk();
    await call(u, "add_to_cart", { dish_id: cheap.id });
    expect((await call(u, "add_to_cart", { dish_id: cheap.id, qty: 2, mode: "set" })).cart.items[0].qty).toBe(2);
    expect((await call(u, "add_to_cart", { dish_id: cheap.id, qty: 0, mode: "set" })).cart.items).toHaveLength(0);
  });
  it("one restaurant per cart unless replace_cart", async () => {
    const u = await mk();
    await call(u, "add_to_cart", { dish_id: cheap.id });
    expect((await call(u, "add_to_cart", { dish_id: other.id })).error_code).toBe("DIFFERENT_RESTAURANT");
    expect((await call(u, "add_to_cart", { dish_id: other.id, replace_cart: true })).ok).toBe(true);
  });
  it("a closed restaurant cannot take orders", async () => {
    const u = await mk();
    const before = await q("SELECT open_min,close_min,is_open FROM restaurants WHERE id=$1", [cheap.restaurant_id]);
    try {
      await q("UPDATE restaurants SET open_min=NULL, close_min=NULL, is_open=false WHERE id=$1", [cheap.restaurant_id]);
      expect((await call(u, "add_to_cart", { dish_id: cheap.id })).error_code).toBe("RESTAURANT_CLOSED");
    } finally {
      const b = before[0] as any;
      await q("UPDATE restaurants SET open_min=$2, close_min=$3, is_open=$4 WHERE id=$1", [cheap.restaurant_id, b.open_min, b.close_min, b.is_open]);
    }
  });
  it("tracks and cancels an order", async () => {
    process.env.ORDER_STEP_SECONDS = "600";
    const u = await mk();
    await call(u, "add_to_cart", { dish_id: cheap.id });
    const p = await call(u, "preview_order", {});
    const o = await call(u, "place_order", { confirmation_id: p.confirmation_id });
    expect((await call(u, "track_order", { order_id: o.order_id })).status).toBe("PLACED");
    expect((await call(u, "cancel_order", { order_id: o.order_id })).status).toBe("CANCELLED");
    expect((await call(u, "track_order", {})).status).toBe("CANCELLED");
    process.env.ORDER_STEP_SECONDS = "2";
  });
  it("filters by price, veg and ETA", async () => {
    const u = await mk({ diet: "nonveg" });
    const s = await call(u, "search_restaurants", { max_price: 150, veg_only: true, max_eta_min: 40, limit: 10 });
    for (const r of s.restaurants) { expect(r.eta_min).toBeLessThanOrEqual(40); for (const d of r.matching_dishes) { expect(d.price).toBeLessThanOrEqual(150); expect(d.veg).toBe(true); } }
  });
});
