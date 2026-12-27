// One tiny database layer: q() runs a query, tx() runs several queries atomically.
// We use the plain `pg` driver. It works with Neon (use the *pooled* connection string)
// and with any local Postgres.
import { Pool, type PoolClient } from "pg";

export type Q = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

const g = globalThis as unknown as { __pool?: Pool };

function pool(): Pool {
  if (!g.__pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    const local = /localhost|127\.0\.0\.1/.test(url);
    g.__pool = new Pool({
      connectionString: url,
      ssl: local ? undefined : { rejectUnauthorized: false },
      max: Number(process.env.PG_POOL_MAX ?? 5),
    });
  }
  return g.__pool;
}

export const q: Q = async (text, params = []) => {
  const res = await pool().query(text, params as unknown[]);
  return res.rows as never;
};

export async function tx<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  const client: PoolClient = await pool().connect();
  const cq: Q = async (text, params = []) => (await client.query(text, params as unknown[])).rows as never;
  try {
    await client.query("BEGIN");
    const out = await fn(cq);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

export async function closeDb() {
  await g.__pool?.end();
  g.__pool = undefined;
}
