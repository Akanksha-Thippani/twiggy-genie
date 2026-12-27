import { runTool } from "@/lib/tools";
import { isResponse, needUser, ok } from "@/lib/http";
export async function GET(req: Request) {
  const u = await needUser();
  if (isResponse(u)) return u;
  const p = new URL(req.url).searchParams;
  const num = (k: string) => (p.get(k) ? Number(p.get(k)) : undefined);
  return ok((await runTool(u, "search_restaurants", {
    query: p.get("query") ?? undefined, cuisine: p.get("cuisine") ?? undefined, veg_only: p.get("veg") === "1" || undefined,
    max_price: num("max_price"), min_rating: num("min_rating"), max_eta_min: num("max_eta"),
  })).result);
}
