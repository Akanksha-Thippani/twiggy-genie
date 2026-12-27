import type { ModelMessage } from "ai";
import { agentEvents } from "@/lib/agent/run";
import { bad, body, isResponse, needUser } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 60;

// Streams newline-delimited JSON events: text, tool, result, error, done.
export async function POST(req: Request) {
  const u = await needUser();
  if (isResponse(u)) return u;
  const b = await body<{ message?: string; history?: ModelMessage[] }>(req);
  const message = String(b.message ?? "").slice(0, 1000).trim();
  if (!message) return bad("Say something first");
  const history = Array.isArray(b.history) ? b.history.slice(-40) : [];
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) return bad("GOOGLE_GENERATIVE_AI_API_KEY is not set on the server", 500);

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => controller.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        for await (const ev of agentEvents(u, history, message)) send(ev);
      } catch (e) {
        console.error("chat failed", e);
        send({ t: "error", message: "The assistant had a problem. Please try again." });
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
}
