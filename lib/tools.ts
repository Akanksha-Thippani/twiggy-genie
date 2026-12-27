// The 8 Twiggy tools, defined ONCE. The /mcp endpoint and the Genie agent both use this list,
// so they can never disagree and every safety rule applies to both.
import * as z from "zod";
import type { User } from "./auth";
import { getMenu, searchRestaurants } from "./services/catalog";
import { addToCart, viewCart } from "./services/cart";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "./services/orders";

const loose = z.looseObject({ ok: z.boolean().optional(), message: z.string().optional(), error_code: z.string().optional() });

export type ToolDef = {
  name: string;
  description: string;
  input: z.ZodObject;
  output: z.ZodType;
  run: (user: User, input: never) => Promise<unknown>;
};

const def = <I extends z.ZodObject>(t: {
  name: string; description: string; input: I; output: z.ZodType; run: (user: User, input: z.infer<I>) => Promise<unknown>;
}): ToolDef => t as unknown as ToolDef;

export const TOOLS: ToolDef[] = [
  def({
    name: "search_restaurants",
    description:
      "Find open restaurants and matching dishes near the user. Filters: cuisine, veg_only, max_price (rupees per dish), min_rating, " +
      "max_eta_min (delivery minutes = preparation + travel), min_spice/max_spice (0 none .. 3 hot), query (dish or cuisine words). " +
      "The user's diet and allergens are already applied: unsafe dishes are never returned.",
    input: z.object({
      query: z.string().max(100).optional(),
      cuisine: z.string().max(50).optional(),
      veg_only: z.boolean().optional(),
      max_price: z.number().positive().optional(),
      min_rating: z.number().min(0).max(5).optional(),
      max_eta_min: z.number().positive().optional(),
      min_spice: z.number().int().min(0).max(3).optional(),
      max_spice: z.number().int().min(0).max(3).optional(),
      city: z.string().max(50).optional(),
      include_closed: z.boolean().optional(),
      limit: z.number().int().min(1).max(10).optional(),
    }),
    output: z.looseObject({
      restaurants: z.array(z.looseObject({ restaurant_id: z.string(), name: z.string() })),
      hidden_by_safety: z.number(),
      note: z.string(),
    }),
    run: (u, i) => searchRestaurants(u, i),
  }),
  def({
    name: "get_menu",
    description: "Get the dishes of one restaurant that are safe for this user (diet and allergens already applied).",
    input: z.object({ restaurant_id: z.string() }),
    output: loose,
    run: (u, i) => getMenu(u, i.restaurant_id),
  }),
  def({
    name: "add_to_cart",
    description:
      "Put a dish in the user's cart. mode 'add' (default) adds qty more; mode 'set' sets the exact quantity, and qty 0 removes the dish " +
      "(use this for 'make it two' or 'remove it'). A cart holds one restaurant; to switch, ask the user and then pass replace_cart=true. " +
      "Dishes with the user's allergen or against their diet are refused by the server.",
    input: z.object({
      dish_id: z.string(), qty: z.number().int().min(0).max(20).optional(),
      mode: z.enum(["add", "set"]).optional(), replace_cart: z.boolean().optional(),
    }),
    output: z.looseObject({ ok: z.boolean(), message: z.string(), cart: z.looseObject({ total: z.number() }) }),
    run: (u, i) => addToCart(u, i),
  }),
  def({
    name: "view_cart",
    description: "Show the user's current cart with items, total and delivery ETA.",
    input: z.object({}),
    output: z.looseObject({ items: z.array(z.looseObject({ dish_id: z.string(), qty: z.number() })), total: z.number() }),
    run: (u) => viewCart(u),
  }),
  def({
    name: "preview_order",
    description:
      "Validate the cart and return a preview with a confirmation_id (valid 5 minutes). ALWAYS call this and show the preview to the user " +
      "before place_order. Pass budget if the user stated a limit like 'under 300'. Warnings (over budget, above ₹2,000) need an extra yes.",
    input: z.object({ budget: z.number().positive().optional() }),
    output: loose,
    run: (u, i) => previewOrder(u, i),
  }),
  def({
    name: "place_order",
    description:
      "Place the order. Needs the confirmation_id from preview_order and only works if the cart is unchanged and the confirmation is unexpired and unused. " +
      "Call it only after the user clearly said yes to the preview.",
    input: z.object({ confirmation_id: z.string(), acknowledge_warnings: z.boolean().optional() }),
    output: loose,
    run: (u, i) => placeOrder(u, i),
  }),
  def({
    name: "track_order",
    description: "Get the live status of an order (PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED). Without order_id returns the latest order.",
    input: z.object({ order_id: z.string().optional() }),
    output: loose,
    run: (u, i) => trackOrder(u, i),
  }),
  def({
    name: "cancel_order",
    description: "Cancel an order. Only possible while it is PLACED or ACCEPTED.",
    input: z.object({ order_id: z.string() }),
    output: loose,
    run: (u, i) => cancelOrder(u, i),
  }),
];

export function jsonSchemaOf(s: z.ZodType, io: "input" | "output") {
  const j = z.toJSONSchema(s, { io, unrepresentable: "any" }) as Record<string, unknown>;
  delete j.$schema;
  return j;
}

/** Run a tool by name with validated input. Never throws: errors become {ok:false,...}. */
export async function runTool(user: User, name: string, raw: unknown): Promise<{ result: Record<string, unknown>; isError: boolean }> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { result: { ok: false, error_code: "UNKNOWN_TOOL", message: `No tool named ${name}` }, isError: true };
  const parsed = tool.input.safeParse(raw ?? {});
  if (!parsed.success) {
    return { result: { ok: false, error_code: "BAD_INPUT", message: z.prettifyError(parsed.error) }, isError: true };
  }
  try {
    const result = (await tool.run(user, parsed.data as never)) as Record<string, unknown>;
    return { result, isError: result.ok === false };
  } catch (e) {
    console.error("tool failed", name, e);
    return { result: { ok: false, error_code: "INTERNAL", message: "Something went wrong. Try again." }, isError: true };
  }
}
