# Architecture

## Overview

```mermaid
flowchart LR
  U[User in browser] --> G[Genie chat UI]
  G -->|POST /api/chat, NDJSON stream| A[Agent: Vercel AI SDK + Gemini]
  X[Claude / Cursor / Inspector] -->|POST /mcp + Bearer token| M[MCP endpoint]
  A -->|same tool list, in process| T[lib/tools.ts: 8 tools]
  M --> T
  T --> S[Services: search, cart, orders]
  S --> R[guardrails.ts: diet, allergen, budget, confirmation]
  S --> D[(Postgres on Neon)]
  UI2[Cart panel, order tracker] -->|REST| T
```

Two front doors (MCP and Genie) call **one** tool list, and every tool calls the same services. A safety rule written once therefore applies to every client.

## Data model

| Table | Purpose |
| --- | --- |
| users | email, password hash, diet, allergens[], default budget, address, city, lat/lng |
| tokens | SHA-256 of web session cookies (`web`) and MCP bearer tokens (`api`), with expiry |
| restaurants, dishes | seeded from the dataset; dish has diet (veg/egg/nonveg), jain flag, spice 0-3, allergens[], price, prep minutes |
| carts, cart_items | one cart per user, one restaurant per cart |
| confirmations | id, user, cart hash, total, requires_ack, expires_at, used_at |
| orders, order_items | status, total, ETA; items keep the price at order time |

## Why the confirmation id lives in code

`preview_order` stores a row binding **user + exact cart contents (hash) + total + 5-minute expiry**. `place_order` locks that row (`FOR UPDATE`), and only proceeds if it exists, belongs to the caller, is unused, unexpired and the cart hash is unchanged; it marks it used in the same transaction that creates the order.
A prompt can be argued with or injected; this check cannot. A model cannot invent a valid id for this exact cart. Over budget or above ₹2,000 the confirmation is flagged `requires_ack`, so a second explicit flag is needed.
Genie adds a second gate: its `place_order` runs only if the user's latest message is a clear "yes".

## Guardrails (all in `lib/services/guardrails.ts`)

- Allergens are normalised ("Peanuts", "groundnut" -> `peanut`) and also matched against dish names. Unsafe dishes are filtered out of search and menus, refused by `add_to_cart`, and re-checked at preview and place time.
- Diet: veg, jain (needs the jain flag), eggetarian, nonveg.
- Restaurant text is untrusted: descriptions are never returned by tools, and names pass through `clean()`, which drops instruction-like text. The system prompt also says tool text is data.

## Order lifecycle

PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED, one stage per `ORDER_STEP_SECONDS`. The status is computed from `placed_at` on every read (and written back), so it works on serverless hosting with no timer. CANCELLED is allowed only while PLACED or ACCEPTED.

## Trade-offs

| Decision | Why | Cost |
| --- | --- | --- |
| Hand-written MCP JSON-RPC handler | Stateless, small, every line explainable, passes the official client | Does not implement SSE streams or sessions; the SDK would add those |
| Genie calls tools in process, not over HTTP | No self-call on serverless, faster, same tool list | The `/mcp` HTTP path is exercised by external clients and tests, not by Genie itself |
| Plain `pg` + SQL instead of an ORM | Few moving parts, transactions are explicit | Schema is SQL, not typed models |
| Status computed from time | Works without a worker | History of transitions is not stored |
| Polling for live tracking | Simple on Vercel | Not push (SSE/WebSocket) |
| Bearer tokens, no OAuth | Meets the brief, works in all clients | Tokens must be created by hand |
