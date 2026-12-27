import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });
import { readFileSync } from "node:fs";
import { q, closeDb } from "../lib/db";

async function main() {
  await q(readFileSync("lib/schema.sql", "utf8"));
  console.log("Tables are ready.");
  await closeDb();
}
main().catch((e) => { console.error(e); process.exit(1); });
