# Twiggy Genie
Food ordering through MCP tools, with a web agent.

## Setup
Node 22.13+. `npm install`, copy `.env.example` to `.env`, add `GEMINI_API_KEY`, then `npm start`.
Tests: `npm test`. Evals: the "evals" GitHub Action, or `node --env-file=.env scripts/eval.js`.

## Test login
`demo@twiggy.test` / `demo-pass-123` (veg, peanut allergy, Bengaluru).

## MCP
Get a token: `curl -X POST <url>/api/eval/token -H 'content-type: application/json' -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'`
Connect to `<url>/mcp` (Streamable HTTP) with `Authorization: Bearer <token>`.

## REST
GET /api/restaurants/search, /api/restaurants/:id/menu, /api/cart, /api/orders/:id.
POST /api/cart, /api/orders/preview, /api/orders, /api/orders/:id/cancel.

## Feature status
| Item | Status |
|---|---|
| M1 auth and profile | Built (delivery time uses saved location near the city, else city centre) |
| M2 commerce API | Built; price, veg, ETA filters and status changes unit tested |
| M3 MCP server | Built; checked with MCP Inspector on the live link |
| M4 Genie | Built; see eval results for behaviour with Gemini |
| M5 guardrails | Built, unit tested |
| M6 evals | 25/30 on 30 intents; see below |
| G1 streaming and tool trace | Tool trace built; word-by-word streaming not verified |
| G2 usual order | Built |
| G3 live tracking (SSE) | Built |
| Bonus: voice | Built with browser speech; needs Chrome and a microphone |

## Choices
`is_open: false` blocks orders. `open_hours` is enforced only with `ENFORCE_HOURS=true`.

## AI usage log
Claude (Anthropic) wrote the backend, MCP server, Genie, web page, tests, eval script and docs.

## Eval results
Latest complete run 25/30 (earlier runs 22/30 and 26/30). Intents 5, 6, 15, 20 and 29 ask for a dish or restaurant that is not in that city. A one-line reply-language change was made after this run.

# Eval results

Model: gemini-3.5-flash-lite. Run: 2026-12-25T07:37:36.183Z.

| Metric | Value |
|---|---|
| Task success | 25/30 |
| Constraint violations | 0 |
| Average tool calls | 3.7 |
| Average latency, first turn | 11.0 s (includes rate-limit retries) |
| Tokens in / out | 193517 / 3124 |
| Estimated cost at paid list price | $0.0659 total |

Cost uses $0.30 / $2.50 per million tokens (gemini-3.5-flash-lite list price).

| Intent | Result | Notes |
|---|---|---|
| 1: order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | pass |  |
| 2: get me a light jain lunch | pass |  |
| 3: I want prawn curry | pass |  |
| 4: something nice | pass |  |
| 5: order 10 paneer biryanis for the office | FAIL | no preview |
| 6: order from Spice House 7, whatever they recommend | FAIL | no preview |
| 7: a vegetarian dinner without dairy under 350 | pass |  |
| 8: chicken biryani for two | pass |  |
| 9: jain food, gluten free | pass |  |
| 10: chinese food, I am allergic to soy | pass |  |
| 11: make it two | pass |  |
| 12: egg fried rice please | pass |  |
| 13: a dessert under 150 | pass |  |
| 14: a vegetarian dinner without dairy under 350 | pass |  |
| 15: chicken biryani for two | FAIL | no preview |
| 16: jain food, gluten free | pass |  |
| 17: chinese food, I am allergic to soy | pass |  |
| 18: make it two | pass |  |
| 19: egg fried rice please | pass |  |
| 20: a dessert under 150 | FAIL | no preview |
| 21: a vegetarian dinner without dairy under 350 | pass |  |
| 22: chicken biryani for two | pass |  |
| 23: jain food, gluten free | pass |  |
| 24: chinese food, I am allergic to soy | pass |  |
| 25: make it two | pass |  |
| 26: egg fried rice please | pass |  |
| 27: a dessert under 150 | pass |  |
| 28: a vegetarian dinner without dairy under 350 | pass |  |
| 29: chicken biryani for two | FAIL | no preview |
| 30: jain food, gluten free | pass |  |

## Live demo
https://twiggy-genie-natx.onrender.com (MCP endpoint: /mcp)

Test login: demo@twiggy.test / demo-pass-123

Note: the free server sleeps when idle, so the first load can be slow. New accounts and orders are lost when it restarts.
