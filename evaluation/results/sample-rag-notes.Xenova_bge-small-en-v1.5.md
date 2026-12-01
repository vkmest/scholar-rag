# Evaluation: sample-rag-notes.json

- Date: 2026-12-01
- Questions: 16
- Embeddings: `Xenova/bge-small-en-v1.5 (local)` · Answers: `deepseek-flash`
- Top-k: 6 · Query rewriting: on · default BM25 weight: 1

## Retrieval

| Strategy | Hit@6 | Precision@6 | Recall@6 | MRR |
|---|---|---|---|---|
| vector | 1.000 | 0.333 | 1.000 | 0.849 |
| keyword | 1.000 | 0.281 | 1.000 | 0.927 |
| hybrid | 1.000 | 0.292 | 1.000 | 0.880 |

## Answers (hybrid retrieval)

| Metric | Value |
|---|---|
| Mean answer similarity | 0.765 |
| Median answer similarity | 0.742 |
| Latency p50 | 3.27 s |
| Latency p95 | 4.20 s |
