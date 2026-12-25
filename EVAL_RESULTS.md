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
