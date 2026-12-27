import { issueToken } from "@/lib/auth";
import { isResponse, needUser, ok } from "@/lib/http";
// A logged-in user can create a bearer token for the MCP endpoint (valid 30 days).
export async function POST() {
  const u = await needUser();
  if (isResponse(u)) return u;
  return ok({ token: await issueToken(u.id, "api", 30) });
}
