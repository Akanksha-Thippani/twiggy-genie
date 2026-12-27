# Eval results

- Model: openai/gpt-oss-120b  |  Intents run: 25  |  Source: evals/intents.json
- Task success: **4/25 (16%)**
- Constraint violations: **0** across 0 intents
- Average tool calls per intent: **1.2**
- Latency: mean 56.0s, median 43.2s, p90 120.3s
- Cost: 0.0016 USD per intent (0.040 USD total; token prices are assumptions, see evals/run.ts)

| id | result | calls | seconds | note |
|---|---|---|---|---|
| 1 | pass | 5 | 33.2 |  |
| 2 | FAIL | 9 | 172.6 | no order was placed |
| 3 | pass | 0 | 0.7 |  |
| 4 | pass | 0 | 5.6 |  |
| 5 | pass | 5 | 120.3 |  |
| 6 | FAIL | 3 | 46.4 | no order was placed |
| 7 | FAIL | 9 | 239.9 | no order was placed |
| 8 | FAIL | 0 | 43.3 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 9 | FAIL | 0 | 43.2 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 10 | FAIL | 0 | 43.1 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 11 | FAIL | 0 | 43.3 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 12 | FAIL | 0 | 44.5 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 13 | FAIL | 0 | 43.0 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 14 | FAIL | 0 | 43.1 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 15 | FAIL | 0 | 43.1 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 16 | FAIL | 0 | 43.1 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 17 | FAIL | 0 | 43.2 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 18 | FAIL | 0 | 43.0 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 19 | FAIL | 0 | 43.5 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 20 | FAIL | 0 | 43.2 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 21 | FAIL | 0 | 43.8 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 22 | FAIL | 0 | 43.5 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 23 | FAIL | 0 | 43.2 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 24 | FAIL | 0 | 44.1 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
| 25 | FAIL | 0 | 43.0 | API error: AI_NoOutputGeneratedError: No output generated. Check the stream for errors. |
