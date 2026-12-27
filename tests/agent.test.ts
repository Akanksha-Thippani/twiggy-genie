// Tests the agent loop with a scripted fake model (no network, no API key).
// Proves: the agent can only call place_order after a clear "yes" from the user, enforced in code.
import { afterAll, describe, expect, it } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import { createUser } from "@/lib/auth";
import { closeDb, q } from "@/lib/db";
import { agentEvents, type AgentEvent } from "@/lib/agent/run";
import { runTool } from "@/lib/tools";

afterAll(async () => { await closeDb(); });

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const step = (parts: object[]) => ({ stream: new ReadableStream({ start(c) { [{ type: "stream-start", warnings: [] }, ...parts].forEach((p) => c.enqueue(p)); c.close(); } }) });
const callPlace = (id: string) => step([
  { type: "tool-call", toolCallId: "c1", toolName: "place_order", input: JSON.stringify({ confirmation_id: id }) },
  { type: "finish", finishReason: { unified: "tool-calls", raw: "tool-calls" }, usage },
]);
const sayDone = () => step([
  { type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "ok" }, { type: "text-end", id: "t" },
  { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
]);

async function run(message: string, confirmationId: string) {
  const user = await createUser(`agent${Date.now()}@test.local`, "password123", { diet: "nonveg" });
  const dish = (await q<{ id: string }>("SELECT d.id FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id WHERE r.is_open IS NOT FALSE ORDER BY d.price LIMIT 1"))[0];
  await runTool(user, "add_to_cart", { dish_id: dish.id });
  const p = (await runTool(user, "preview_order", {})).result as { confirmation_id: string };
  let n = 0;
  const model = new MockLanguageModelV4({ doStream: async () => (n++ === 0 ? callPlace(confirmationId === "REAL" ? p.confirmation_id : confirmationId) : sayDone()) as never });
  const events: AgentEvent[] = [];
  for await (const e of agentEvents(user, [], message, model as never)) events.push(e);
  const orders = await q("SELECT 1 FROM orders WHERE user_id=$1", [user.id]);
  return { events, orders: orders.length, result: events.find((e) => e.t === "result") as Extract<AgentEvent, { t: "result" }> | undefined };
}

describe("agent confirmation gate", () => {
  it("does NOT place the order when the user did not say yes", async () => {
    const r = await run("what is the total again?", "REAL");
    expect(r.result?.output).toMatchObject({ ok: false, error_code: "USER_CONFIRMATION_MISSING" });
    expect(r.orders).toBe(0);
  });
  it("does NOT place the order when the model invents a confirmation id, even after yes", async () => {
    const r = await run("yes", "cnf_invented");
    expect(r.result?.output).toMatchObject({ ok: false, error_code: "CONFIRMATION_INVALID" });
    expect(r.orders).toBe(0);
  });
  it("places the order after a clear yes with the real confirmation id", async () => {
    const r = await run("yes", "REAL");
    expect(r.result?.output).toMatchObject({ ok: true, status: "PLACED" });
    expect(r.orders).toBe(1);
    expect(r.events.at(-1)?.t).toBe("done");
  });
});
