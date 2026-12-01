# Evaluation: benchmark-AMRC.json

- Date: 2026-12-01
- Questions: 10
- Embeddings: `Xenova/multilingual-e5-small (local)` · Answers: `deepseek-flash`
- Top-k: 6 · Query rewriting: on

## Retrieval

| Strategy | Hit@6 | Precision@6 | Recall@6 | MRR |
|---|---|---|---|---|
| vector | 0.800 | 0.217 | 0.750 | 0.670 |
| keyword | 0.900 | 0.217 | 0.850 | 0.692 |
| hybrid | 1.000 | 0.267 | 0.950 | 0.767 |
