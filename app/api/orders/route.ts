import { q } from "@/lib/db";
import { trackOrder } from "@/lib/services/orders";
import { isResponse, needUser, ok } from "@/lib/http";

// Active orders for the live tracker (status is computed by the simulator on every read).
export async function GET() {
  const u = await needUser();
  if (isResponse(u)) return u;
  const rows = await q<{ id: string }>("SELECT id FROM orders WHERE user_id=$1 ORDER BY placed_at DESC LIMIT 5", [u.id]);
  const orders = [];
  for (const r of rows) orders.push(await trackOrder(u, { order_id: r.id }));
  return ok({ orders });
}
