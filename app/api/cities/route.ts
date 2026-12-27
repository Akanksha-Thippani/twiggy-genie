import { q } from "@/lib/db";
import { ok } from "@/lib/http";
export async function GET() {
  const rows = await q<{ city: string }>("SELECT DISTINCT city FROM restaurants WHERE city <> '' ORDER BY city");
  return ok({ cities: rows.map((r) => r.city) });
}
