# Evaluation: sample-rag-notes.json

- Date: 2026-12-01
- Questions: 16
- Embeddings: `gemini-embedding-2` (768 dims) · Answers: `deepseek-flash`
- Top-k: 6 · Query rewriting: on

## Retrieval

| Strategy | Hit@6 | Precision@6 | Recall@6 | MRR |
|---|---|---|---|---|
| vector | 1.000 | 0.354 | 1.000 | 1.000 |
| keyword | 1.000 | 0.292 | 1.000 | 0.969 |
| hybrid | 1.000 | 0.323 | 1.000 | 0.969 |

## Answers (hybrid retrieval)

| Metric | Value |
|---|---|
| Mean answer similarity | 0.833 |
| Median answer similarity | 0.852 |
| Latency p50 | 3.08 s |
| Latency p95 | 3.82 s |
