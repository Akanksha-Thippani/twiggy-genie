// The cart panel in the UI reads and edits the cart through these tool functions, so the same guardrails apply.
import { runTool } from "@/lib/tools";
import { body, isResponse, needUser, ok } from "@/lib/http";

export async function GET() {
  const u = await needUser();
  if (isResponse(u)) return u;
  return ok((await runTool(u, "view_cart", {})).result);
}
export async function POST(req: Request) {
  const u = await needUser();
  if (isResponse(u)) return u;
  return ok((await runTool(u, "add_to_cart", await body(req))).result);
}
