import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { q } from "./db";
import { DIETS, normAllergens, type Diet } from "./services/guardrails";

export type User = {
  id: number; email: string; name: string; diet: Diet; allergens: string[];
  budget: number; address: string; city: string; lat: number | null; lng: number | null;
};
const COLS = "id,email,name,diet,allergens,budget,address,city,lat,lng";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export async function issueToken(userId: number, kind: "web" | "api", days: number): Promise<string> {
  const token = (kind === "api" ? "twg_" : "web_") + randomBytes(32).toString("hex");
  await q("INSERT INTO tokens(token_hash,user_id,kind,expires_at) VALUES($1,$2,$3, now() + ($4 || ' days')::interval)",
    [sha(token), userId, kind, String(days)]);
  return token; // the plain token is shown once; only its hash is stored
}

/** Look up a user from a bearer token (used by the MCP endpoint). */
export async function userFromToken(token: string | null | undefined): Promise<User | null> {
  if (!token) return null;
  const rows = await q<User>(
    `SELECT u.${COLS.split(",").join(",u.")} FROM tokens t JOIN users u ON u.id=t.user_id
     WHERE t.token_hash=$1 AND t.expires_at > now()`, [sha(token)]);
  return rows[0] ?? null;
}

export const COOKIE = "twg_session";

export async function currentUser(): Promise<User | null> {
  const jar = await cookies();
  return userFromToken(jar.get(COOKIE)?.value);
}

export async function setSession(userId: number) {
  const token = await issueToken(userId, "web", 14);
  const jar = await cookies();
  jar.set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 14 * 86400 });
}
export async function clearSession() {
  const jar = await cookies();
  const t = jar.get(COOKIE)?.value;
  if (t) await q("DELETE FROM tokens WHERE token_hash=$1", [sha(t)]);
  jar.delete(COOKIE);
}

// ---------- users ----------
export type ProfileInput = Partial<Pick<User, "name" | "diet" | "allergens" | "budget" | "address" | "city">>;

export async function cityCentre(city: string): Promise<{ lat: number; lng: number } | null> {
  const r = await q<{ lat: number; lng: number }>(
    "SELECT avg(lat) AS lat, avg(lng) AS lng FROM restaurants WHERE lower(city)=lower($1) AND lat IS NOT NULL", [city]);
  return r[0]?.lat != null ? { lat: Number(r[0].lat), lng: Number(r[0].lng) } : null;
}

export function validateProfile(p: ProfileInput): string | null {
  if (p.diet !== undefined && !DIETS.includes(p.diet)) return `diet must be one of ${DIETS.join(", ")}`;
  if (p.budget !== undefined && (!Number.isFinite(p.budget) || p.budget < 0 || p.budget > 100000)) return "budget must be between 0 and 100000";
  return null;
}

export async function createUser(email: string, password: string, profile: ProfileInput = {}): Promise<User> {
  const hash = await bcrypt.hash(password, 10);
  const city = profile.city ?? "";
  const centre = city ? await cityCentre(city) : null;
  const rows = await q<User>(
    `INSERT INTO users(email,password_hash,name,diet,allergens,budget,address,city,lat,lng)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${COLS}`,
    [email.toLowerCase().trim(), hash, profile.name ?? "", profile.diet ?? "veg", normAllergens(profile.allergens),
     profile.budget ?? 500, profile.address ?? "", city, centre?.lat ?? null, centre?.lng ?? null]);
  return rows[0];
}

export async function verifyLogin(email: string, password: string): Promise<User | null> {
  const rows = await q<User & { password_hash: string }>(
    `SELECT ${COLS}, password_hash FROM users WHERE email=$1`, [email.toLowerCase().trim()]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(password, u.password_hash))) return null;
  const { password_hash: _ignored, ...user } = u; void _ignored;
  return user;
}

export async function updateProfile(userId: number, p: ProfileInput): Promise<User> {
  const cur = (await q<User>(`SELECT ${COLS} FROM users WHERE id=$1`, [userId]))[0];
  const city = p.city ?? cur.city;
  const centre = p.city !== undefined || p.address !== undefined ? await cityCentre(city) : null;
  const rows = await q<User>(
    `UPDATE users SET name=$2, diet=$3, allergens=$4, budget=$5, address=$6, city=$7,
       lat=COALESCE($8,lat), lng=COALESCE($9,lng) WHERE id=$1 RETURNING ${COLS}`,
    [userId, p.name ?? cur.name, p.diet ?? cur.diet, p.allergens ? normAllergens(p.allergens) : cur.allergens,
     p.budget ?? cur.budget, p.address ?? cur.address, city, centre?.lat ?? null, centre?.lng ?? null]);
  return rows[0];
}
