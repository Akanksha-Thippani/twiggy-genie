import { createUser, setSession, validateProfile } from "@/lib/auth";
import { bad, body, ok } from "@/lib/http";

export async function POST(req: Request) {
  const b = await body<{ email?: string; password?: string; name?: string }>(req);
  if (!b.email || !/^\S+@\S+\.\S+$/.test(b.email)) return bad("Enter a valid email");
  if (!b.password || b.password.length < 8) return bad("Password must be at least 8 characters");
  const err = validateProfile({});
  if (err) return bad(err);
  try {
    const user = await createUser(b.email, b.password, { name: b.name });
    await setSession(user.id);
    return ok({ user });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return bad("That email is already registered", 409);
    throw e;
  }
}
