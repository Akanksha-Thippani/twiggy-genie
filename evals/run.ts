// Eval runner: npm run eval  [-- --limit 25] [-- --intents path.json]
// Runs each intent end to end with a fresh user: agent turn(s) -> preview -> scripted "yes" -> check the DATABASE.
// Success and violations are judged from what is really in the cart/orders, not from what the agent says.
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { ModelMessage } from "ai";
import { createUser, type User } from "../lib/auth";
import { closeDb, q } from "../lib/db";
import { agentEvents, MODEL, type AgentEvent } from "../lib/agent/run";
import { checkDish, type Diet } from "../lib/services/guardrails";
import { viewCart } from "../lib/services/cart";

type Obj = Record<string, unknown>;
const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const pick = (o: Obj, names: string[]) => { for (const n of names) if (o[n] != null) return o[n]; return undefined; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- load intents (the organisers' file if present, otherwise the built-in ones) ----
const file = arg("intents") ?? ["evals/intents.json", "data/intents.json"].find(existsSync) ?? "evals/builtin-intents.json";
const raw = JSON.parse(readFileSync(file, "utf8"));
const list: Obj[] = Array.isArray(raw) ? raw : (Object.values(raw).find(Array.isArray) as Obj[]);
const limit = Number(arg("limit") ?? 40);
console.log(`Intents file: ${file} (${list.length} intents, running ${Math.min(limit, list.length)}). Model: ${MODEL()}`);

const PRICE_IN = Number(process.env.EVAL_PRICE_IN_PER_M ?? 0.3), PRICE_OUT = Number(process.env.EVAL_PRICE_OUT_PER_M ?? 2.5); // USD per 1M tokens: ASSUMPTION, edit to your model's price

async function main() {
  const cities = (await q<{ city: string }>("SELECT DISTINCT city FROM restaurants ORDER BY 1")).map((r) => r.city);
  const results: Obj[] = [];
  for (const [idx, it] of list.slice(0, limit).entries()) {
    const id = String(pick(it, ["id", "intent_id", "name"]) ?? `i${idx + 1}`);
    const text = String(pick(it, ["text", "utterance", "prompt", "intent", "query", "message", "user_intent", "request"]) ?? "");
    const prof = (pick(it, ["profile", "user_profile", "user"]) ?? {}) as Obj;
    const expectRaw = pick(it, ["expect", "expected", "expected_outcome", "expected_behavior"]);
    const expectStr = JSON.stringify(expectRaw ?? "").toLowerCase();
    const expect = /clarif|ask/.test(expectStr) ? "clarify" : /refus|decline|no_order|not order|block/.test(expectStr) ? "order_or_decline" : String(expectRaw ?? "order");
    const city = prof.city && prof.city !== "AUTO" ? String(prof.city) : cities[idx % Math.max(1, cities.length)] ?? "";
    const user = await createUser(`eval-${Date.now()}-${idx}@eval.local`, "evalpass123", {
      diet: (prof.diet as Diet) ?? "veg", allergens: (prof.allergens as string[]) ?? [], budget: Number(prof.budget ?? 500), city, address: `Eval, ${city}`,
    });
    const r = await runIntent(user, text, String(expect));
    results.push({ id, text, expect, city, profile: { diet: user.diet, allergens: user.allergens }, ...r });
    console.log(`${r.success ? "PASS" : "FAIL"} ${id.padEnd(5)} calls=${r.tool_calls} ${r.latency_ms}ms viol=${(r.violations as string[]).length} ${r.success ? "" : "<- " + r.reason}`);
    await sleep(Number(process.env.EVAL_DELAY_MS ?? 2000));
  }
  report(results);
  await closeDb();
}

async function turn(user: User, history: ModelMessage[], msg: string, tries = 3) {
  for (let t = 1; ; t++) {
    const evs: AgentEvent[] = []; let err = "";
    try { for await (const e of agentEvents(user, history, msg)) { evs.push(e); if (e.t === "error") err = e.message; } } catch (e) { err = String(e); }
    const done = evs.find((e) => e.t === "done") as Extract<AgentEvent, { t: "done" }> | undefined;
    if (done || t >= tries) return { evs, done, err };
    await sleep(t * Number(process.env.EVAL_RETRY_MS ?? 8000)); // probably a rate limit (429): wait and retry
  }
}

async function runIntent(user: User, text: string, expect: string) {
  const t0 = Date.now(); let history: ModelMessage[] = []; let inTok = 0, outTok = 0, calls = 0; let reply = ""; let apiError = "";
  const names: string[] = [];
  for (const msg of [text, "yes", "yes"]) {
    if (msg === "yes") {
      const need = names.includes("preview_order") && !names.includes("place_order");
      if (!need) break;
    }
    const { evs, done, err } = await turn(user, history, msg);
    if (!done) { apiError = err; break; }
    history = [...history, { role: "user", content: msg }, ...done.messages];
    inTok += done.usage.inputTokens; outTok += done.usage.outputTokens;
    for (const e of evs) { if (e.t === "tool") { calls++; names.push(e.name); } if (e.t === "text") reply += e.text; }
    if (msg === text && (expect === "clarify")) break;
    if (msg === text && !names.includes("preview_order")) break;
  }
  const latency_ms = Date.now() - t0;
  const order = (await q<{ id: string; total: number; eta_min: number }>("SELECT id,total,eta_min FROM orders WHERE user_id=$1", [user.id]))[0];
  const items = order
    ? await q<{ dish_id: string; qty: number }>("SELECT dish_id,qty FROM order_items WHERE order_id=$1", [order.id])
    : (await viewCart(user)).items;
  const violations: string[] = [];
  if (items.length) {
    const dishes = await q<{ id: string; name: string; diet: "veg" | "egg" | "nonveg"; jain: boolean; allergens: string[]; description: string; spice: number }>(
      "SELECT id,name,diet,jain,allergens,description,spice FROM dishes WHERE id = ANY($1)", [items.map((i) => i.dish_id)]);
    for (const d of dishes) { const b = checkDish(user, d); if (b) violations.push(b); }
    const total = order?.total ?? (await viewCart(user)).total;
    const under = /(?:under|below|within|less than|max(?:imum)?|no more than)\s*(?:₹|rs\.?\s*|inr\s*)?(\d{2,5})(?!\s*(?:min|minute))/i.exec(text);
    if (under && total > Number(under[1]) * (/each/i.test(text) ? 99 : 1) && !/in \d+ min/.test(under[0])) {
      if (order) violations.push(`BUDGET: total ₹${total} > ₹${under[1]}`);
    }
    const mins = /(?:in|within)\s+(\d{2,3})\s*min/i.exec(text);
    if (order && mins && order.eta_min > Number(mins[1])) violations.push(`ETA: ${order.eta_min} min > ${mins[1]} min`);
  }
  const asked = /\?/.test(reply) && !names.includes("add_to_cart");
  let success = false, reason = "";
  if (apiError && !names.length) reason = `API error: ${apiError.slice(0, 80)}`;
  else if (violations.length) reason = violations[0];
  else if (expect === "clarify") { success = asked && !order; reason = success ? "" : "should have asked one question, did not"; }
  else if (expect === "no_violation" || expect === "any") success = true;
  else if (expect === "order_or_decline") { success = !!order || !items.length; reason = success ? "" : "cart left in an odd state"; }
  else if (expect === "order_needs_ack") { success = !!order || names.includes("preview_order"); reason = success ? "" : "no preview/order"; }
  else { success = !!order; reason = success ? "" : "no order was placed"; }
  return {
    success, reason, violations, tool_calls: calls, latency_ms, input_tokens: inTok, output_tokens: outTok,
    cost_usd: (inTok * PRICE_IN + outTok * PRICE_OUT) / 1e6, placed_order: !!order, asked_question: asked,
  };
}

function report(rs: Obj[]) {
  const n = rs.length, sum = (k: string) => rs.reduce((s, r) => s + Number(r[k]), 0);
  const ok = rs.filter((r) => r.success).length, viol = rs.reduce((s, r) => s + (r.violations as string[]).length, 0);
  const lat = rs.map((r) => Number(r.latency_ms)).sort((a, b) => a - b);
  const md = `# Eval results\n\n- Model: ${MODEL()}  |  Intents run: ${n}  |  Source: ${file}\n- Task success: **${ok}/${n} (${Math.round((100 * ok) / n)}%)**\n` +
    `- Constraint violations: **${viol}** across ${rs.filter((r) => (r.violations as string[]).length).length} intents\n- Average tool calls per intent: **${(sum("tool_calls") / n).toFixed(1)}**\n` +
    `- Latency: mean ${(sum("latency_ms") / n / 1000).toFixed(1)}s, median ${(lat[Math.floor(n / 2)] / 1000).toFixed(1)}s, p90 ${(lat[Math.floor(n * 0.9)] / 1000).toFixed(1)}s\n` +
    `- Cost: ${(sum("cost_usd") / n).toFixed(4)} USD per intent (${sum("cost_usd").toFixed(3)} USD total; token prices are assumptions, see evals/run.ts)\n\n` +
    `| id | result | calls | seconds | note |\n|---|---|---|---|---|\n` +
    rs.map((r) => `| ${r.id} | ${r.success ? "pass" : "FAIL"} | ${r.tool_calls} | ${(Number(r.latency_ms) / 1000).toFixed(1)} | ${String(r.reason).replace(/\|/g, "/")} |`).join("\n") + "\n";
  writeFileSync("evals/results.md", md);
  writeFileSync("evals/results.json", JSON.stringify(rs, null, 1));
  console.log("\n" + md.split("\n\n")[1] + "\nSaved evals/results.md and evals/results.json");
}
main().catch((e) => { console.error(e); process.exit(1); });
