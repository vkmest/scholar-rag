# Evaluation: benchmark-AMRC.json

- Date: 2026-12-01
- Questions: 10
- Embeddings: `Xenova/bge-small-en-v1.5 (local)` · Answers: `deepseek-flash`
- Top-k: 3 · Query rewriting: on · default BM25 weight: 1

## Retrieval

| Strategy | Hit@3 | Precision@3 | Recall@3 | MRR |
|---|---|---|---|---|
| vector | 0.900 | 0.400 | 0.800 | 0.850 |
| keyword | 0.600 | 0.267 | 0.600 | 0.533 |
| hybrid | 0.900 | 0.400 | 0.850 | 0.833 |
