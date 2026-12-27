import { updateProfile, validateProfile, type ProfileInput } from "@/lib/auth";
import { bad, body, isResponse, needUser, ok } from "@/lib/http";

export async function GET() {
  const u = await needUser();
  return isResponse(u) ? u : ok({ user: u });
}
export async function PUT(req: Request) {
  const u = await needUser();
  if (isResponse(u)) return u;
  const b = await body<ProfileInput>(req);
  const err = validateProfile(b);
  if (err) return bad(err);
  if (b.allergens !== undefined && !Array.isArray(b.allergens)) return bad("allergens must be a list");
  return ok({ user: await updateProfile(u.id, b) });
}
