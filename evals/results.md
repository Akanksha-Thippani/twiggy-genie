# Eval results

- Model: qwen/qwen3.8-27b  |  Intents run: 25  |  Source: evals/intents.json
- Task success: **11/25 (44%)**
- Constraint violations: **0** across 0 intents
- Average tool calls per intent: **2.6**
- Latency: mean 58.0s, median 48.5s, p90 117.4s
- Cost: 0.0033 USD per intent (0.082 USD total; token prices are assumptions, see evals/run.ts)

| id | result | calls | seconds | note |
|---|---|---|---|---|
| 1 | FAIL | 5 | 129.2 | no order was placed |
| 2 | FAIL | 4 | 110.8 | no order was placed |
| 3 | pass | 1 | 32.8 |  |
| 4 | pass | 1 | 32.5 |  |
| 5 | pass | 7 | 177.1 |  |
| 6 | FAIL | 3 | 49.6 | no order was placed |
| 7 | FAIL | 6 | 110.2 | no order was placed |
| 8 | FAIL | 2 | 64.6 | no order was placed |
| 9 | FAIL | 1 | 25.8 | no order was placed |
| 10 | pass | 3 | 60.7 |  |
| 11 | pass | 1 | 14.2 |  |
| 12 | pass | 1 | 15.4 |  |
| 13 | FAIL | 1 | 36.2 | no order was placed |
| 14 | FAIL | 1 | 36.2 | no order was placed |
| 15 | FAIL | 2 | 48.5 | no order was placed |
| 16 | FAIL | 1 | 38.3 | no order was placed |
| 17 | pass | 3 | 54.8 |  |
| 18 | pass | 1 | 23.4 |  |
| 19 | pass | 0 | 4.8 |  |
| 20 | FAIL | 7 | 95.9 | no order was placed |
| 21 | FAIL | 4 | 70.1 | no order was placed |
| 22 | FAIL | 3 | 117.4 | no order was placed |
| 23 | FAIL | 3 | 50.3 | no order was placed |
| 24 | pass | 3 | 37.3 |  |
| 25 | pass | 1 | 13.2 |  |
