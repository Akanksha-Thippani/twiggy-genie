import { currentUser, type User } from "./auth";
export const ok = (body: unknown, status = 200) => Response.json(body, { status });
export const bad = (message: string, status = 400) => Response.json({ error: message }, { status });
export async function needUser(): Promise<User | Response> {
  return (await currentUser()) ?? bad("Not logged in", 401);
}
export const isResponse = (x: unknown): x is Response => x instanceof Response;
export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try { return (await req.json()) as T; } catch { return {} as T; }
}
