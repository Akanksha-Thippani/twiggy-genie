# Twiggy Genie

Order food from any MCP-capable AI assistant (Claude, Cursor, MCP Inspector) or from Twiggy's own chat, **Genie**.
The AI suggests; the server decides. Allergen, diet, budget and confirmation rules are enforced in code.

- Live app: https://twiggy-genie-two-chi.vercel.app
- MCP endpoint: `<live-url>/mcp` (Streamable HTTP, `Authorization: Bearer <token>`)
- Architecture, data model and trade-offs: [ARCHITECTURE.md](ARCHITECTURE.md)

## Run it locally

```bash
npm install
cp .env.example .env.local          # then fill DATABASE_URL and Groq (openai/gpt-oss-120b)
# put the organisers' restaurants JSON and dishes JSON in data/  (file names must contain "restaurant" / "dish")
npm run db:migrate
npm run db:seed                     # prints the detected field names and how many rows it loaded
npm run dev                         # http://localhost:3000
```

Other commands: `npm test` (needs a migrated and seeded database), `npm run eval`, `npm run build`.

## Test logins and tokens

- **Web:** sign up at `/login` (any email, 8+ character password), then choose diet, allergens, budget and city on `/profile`.
- **MCP token for a real client:** on `/profile` press "Create MCP token".
- **Test token for automated tests:**

```bash
curl -X POST <live-url>/api/eval/token -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# -> {"token":"twg_..."}   (a brand-new user with that profile)
```

### Connect a client

- **MCP Inspector:** `npx @modelcontextprotocol/inspector`, transport *Streamable HTTP*, URL `<live-url>/mcp`, add header `Authorization: Bearer <token>`.
- **Cursor** (`~/.cursor/mcp.json`):
  `{"mcpServers":{"twiggy":{"url":"<live-url>/mcp","headers":{"Authorization":"Bearer <token>"}}}}`
- **Claude Desktop:** custom connectors only support OAuth, so bridge with `mcp-remote`:
  `{"mcpServers":{"twiggy":{"command":"npx","args":["mcp-remote","<live-url>/mcp","--header","Authorization:${AUTH}"],"env":{"AUTH":"Bearer <token>"}}}}`

## The 8 MCP tools

`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order` (returns a confirmation id), `place_order` (needs that id), `track_order`, `cancel_order`.
Each has a typed input schema and output schema. `add_to_cart` has `mode: "set"` so "make it two" and "remove it" need no extra tool.

## Feature status

| Item | Status | Notes |
| --- | --- | --- |
| M1 Auth and profile | done | bcrypt passwords, httpOnly session cookie, hashed tokens, every query filtered by the token's user |
| M2 Commerce API | done | filters, ETA = prep + 4 min/km, lifecycle by simulator, closed restaurants refuse orders (IST, hours across midnight) |
| M3 MCP server | done | tested with the official MCP TypeScript client; hand-written JSON-RPC handler, stateless |
| M4 Genie agent | done | multi-turn with tool history, one clarifying question, preview then yes (code-enforced) |
| M5 Guardrails | done | `lib/services/guardrails.ts`; tested in `tests/` |
| M6 Evals | script done | **results below must come from your own run** |
| G1 Streaming and tool trace | done | NDJSON stream, collapsible tool calls |
| G2 Preference memory | not done | |
| G3 Live tracking | partly | the UI polls every 3 s; no SSE or WebSocket |
| Bonus | not done | |

## Evals (M6)

```bash
npm run eval                  # runs evals/intents.json if present (copy the organisers' 40 intents there), else 30 built-in intents
npm run eval -- --limit 25
```

It creates a fresh user per intent, runs the agent, plays a scripted "yes" after the preview, then judges **from the database**
(violations = allergen, diet, budget, ETA). Output: `evals/results.md` and `evals/results.json`.

### Results
- Model: qwen/qwen3.8-27b (Groq free tier). The live app uses openai/gpt-oss-20b.
- Intents run: 25, from evals/intents.json
- Task success: 11/25 (44%)
- Constraint violations: 0
- Average tool calls: 2.6
- Latency: mean 58.0s, median 48.5s, p90 117.4s
- Estimated cost: $0.0033 per intent (assumed token prices)
- Known issues: at least one failure exceeded the input token limit. Most failures ended with no order placed.
- Next step: trim chat history and tool results, and study the failed cases.
- An earlier run on openai/gpt-oss-120b scored 4/25 after hitting the daily request limit.

## Tests

`npm test` runs 46 tests: guardrail rules, the confirmation flow (missing, expired, reused, changed cart, another user's id),
per-user isolation, closed restaurants, the ₹2,000 rule, and the agent loop with a scripted fake model that proves `place_order`
cannot run without a real "yes".

## Known limits

- The dataset field names are guessed in `scripts/seed.ts` (alias lists at the top); the seed prints what it found.
- No rate limiting, payments or real OAuth for MCP (bearer tokens only).
- The order simulator is computed from timestamps, so there is no background worker.

## AI usage log

_Fill this in truthfully. Example:_
- Claude (AI assistant) generated most of the code, including the backend, MCP server, agent, guardrails, tests, UI and bug fixes, and guided the setup.
- I set up Neon, GitHub and Vercel, added the API keys, loaded the dataset and ran the tests.
- I applied the fixes and switched the agent from Gemini to Groq with Claude's instructions.