# Architecture
```mermaid
flowchart LR
  B[Browser] -->|/api/chat, NDJSON stream| G[Genie]
  G -->|generateContent| L[Gemini]
  G -->|MCP, user's bearer token| M[/mcp]
  E[External MCP client] --> M
  R[REST API] --> C[Commerce rules]
  M --> C
  C --> D[(SQLite)]
```
One Node process. MCP and REST call the same functions, so rules cannot differ.

## Data model
- users(id, email, pass = salt and scrypt hash, profile JSON)
- tokens(SHA-256 hash, user_id, expires)
- restaurants(id, data), dishes(id, restaurant_id, data)
- carts(user_id, dish_id, qty)
- previews(id, user_id, cart snapshot, expires, used)
- orders(id, user_id, items, total, created, cancelled)
- sessions(token hash, chat history, excluded allergens, pending preview)

## Safety
- Diet, allergen and closed-restaurant checks run in add_to_cart and again at preview and order.
- Confirmation id: per user, 5 minutes, single use, void if the cart changes.
- Genie's model has no place_order tool. The server places the order on an explicit "yes".
- Restaurant descriptions are never returned to any client or model.
- Diet, budget and time limits said in chat are forced onto tool calls in code.

## Trade-offs and limits
- SQLite keeps setup small, but a host without a persistent disk loses users, tokens and orders on restart.
- Order status is derived from elapsed time (30 s per step), with no timers.
- With an external MCP client, the server cannot prove a human said yes, including above ₹2000.
- Allergens mentioned in chat are detected by English keyword patterns.
- Delivery time uses the browser location if near the city, else the city centre. The typed address is not geocoded.
- No rate limiting. One restaurant per cart.
