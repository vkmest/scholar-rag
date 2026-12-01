# Evaluation: benchmark-AMRC.json

- Date: 2026-12-01
- Questions: 10
- Embeddings: `Snowflake/snowflake-arctic-embed-xs (local)` · Answers: `deepseek-flash`
- Top-k: 6 · Query rewriting: on

## Retrieval

| Strategy | Hit@6 | Precision@6 | Recall@6 | MRR |
|---|---|---|---|---|
| vector | 0.900 | 0.267 | 0.850 | 0.817 |
| keyword | 0.800 | 0.183 | 0.700 | 0.675 |
| hybrid | 0.900 | 0.250 | 0.850 | 0.733 |
