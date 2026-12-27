import { setSession, verifyLogin } from "@/lib/auth";
import { bad, body, ok } from "@/lib/http";

export async function POST(req: Request) {
  const b = await body<{ email?: string; password?: string }>(req);
  if (!b.email || !b.password) return bad("Email and password are required");
  const user = await verifyLogin(b.email, b.password);
  if (!user) return bad("Wrong email or password", 401);
  await setSession(user.id);
  return ok({ user });
}
