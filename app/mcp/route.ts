// MCP server over "Streamable HTTP", written by hand so every line is explainable.
// A client POSTs JSON-RPC messages; we answer with JSON. Auth = "Authorization: Bearer <token>".
import { userFromToken } from "@/lib/auth";
import { jsonSchemaOf, runTool, TOOLS } from "@/lib/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SUPPORTED = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const rpcError = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export async function POST(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const token = /^Bearer\s+(.+)$/i.exec(auth)?.[1];
  const user = await userFromToken(token);
  if (!user) {
    return json({ error: "invalid_token", error_description: "Send 'Authorization: Bearer <token>'. See README for how to get one." }, 401,
      { "www-authenticate": 'Bearer realm="twiggy-mcp"' });
  }

  let body: unknown;
  try { body = await req.json(); } catch { return json(rpcError(null, -32700, "Parse error"), 400); }

  const handle = async (m: Rpc) => {
    const isNotification = m.id === undefined;
    switch (m.method) {
      case "initialize": {
        const asked = String(m.params?.protocolVersion ?? "");
        return { jsonrpc: "2.0", id: m.id, result: {
          protocolVersion: SUPPORTED.includes(asked) ? asked : SUPPORTED[1],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "twiggy-mcp", version: "1.0.0" },
          instructions: "Twiggy food ordering. Always call preview_order and wait for the user's yes before place_order.",
        } };
      }
      case "ping": return { jsonrpc: "2.0", id: m.id, result: {} };
      case "tools/list":
        return { jsonrpc: "2.0", id: m.id, result: { tools: TOOLS.map((t) => ({
          name: t.name, description: t.description,
          inputSchema: jsonSchemaOf(t.input, "input"), outputSchema: jsonSchemaOf(t.output, "output"),
        })) } };
      case "tools/call": {
        const name = String(m.params?.name ?? "");
        const { result, isError } = await runTool(user, name, m.params?.arguments);
        return { jsonrpc: "2.0", id: m.id, result: {
          content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError,
        } };
      }
      default:
        return isNotification ? null : rpcError(m.id, -32601, `Method not found: ${m.method}`);
    }
  };

  const msgs = (Array.isArray(body) ? body : [body]) as Rpc[];
  const out = (await Promise.all(msgs.map((m) => (m?.method ? handle(m) : null)))).filter(Boolean);
  if (!out.length) return new Response(null, { status: 202 });       // only notifications were sent
  return json(Array.isArray(body) ? out : out[0]);
}

// We do not offer a server-to-client stream or sessions, which the spec allows.
export const GET = () => new Response("Use POST", { status: 405, headers: { allow: "POST" } });
export const DELETE = () => new Response(null, { status: 405, headers: { allow: "POST" } });
