// Contract required by the organisers' tests:
// POST {"diet": "...", "allergens": [...], "city": "...", "budget": 500}  ->  {"token": "..."}
import { randomBytes } from "node:crypto";
import { createUser, issueToken, validateProfile } from "@/lib/auth";
import { DIETS, type Diet } from "@/lib/services/guardrails";
import { bad, body, ok } from "@/lib/http";

export async function POST(req: Request) {
  const b = await body<{ diet?: Diet; allergens?: string[]; city?: string; budget?: number }>(req);
  const profile = {
    diet: b.diet ?? "veg",
    allergens: Array.isArray(b.allergens) ? b.allergens.map(String) : [],
    city: b.city ?? "",
    budget: b.budget ?? 500,
    address: b.city ? `Test address, ${b.city}` : "Test address",
    name: "Eval user",
  };
  if (!DIETS.includes(profile.diet)) return bad(`diet must be one of ${DIETS.join(", ")}`);
  const err = validateProfile(profile);
  if (err) return bad(err);
  const user = await createUser(`eval-${randomBytes(6).toString("hex")}@eval.twiggy.test`, randomBytes(18).toString("hex"), profile);
  return ok({ token: await issueToken(user.id, "api", 7) });
}
