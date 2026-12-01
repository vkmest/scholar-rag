# Changelog

## 2.1.0 (December 2026)

**On-device embeddings**
- Embeddings run in the browser by default: `bge-small-en-v1.5` (34 MB, quantized ONNX) in a Web Worker via transformers.js. No API key, no quota, and documents stay on the device.
- The model was chosen by benchmark on a 126-page lecture PDF (bge-small vs. arctic-embed-xs vs. multilingual-e5-small).
- Cross-origin isolation headers enable multi-threaded WebAssembly in production: a 126-page PDF indexes in about 45 s.
- Gemini embeddings remain available (`EMBEDDING_PROVIDER=gemini`). The client paces requests to the free-tier quota (100 texts/min) and honors the API's retry delay.

**Reliability**
- Answers interrupted by a page reload are restored and can be retried.
- The model download retries automatically on network errors.
- Math in `\( … \)` / `\[ … \]` notation (DeepSeek's default) now renders.
- Running headers/footers are stripped from PDF pages before chunking.
- Documents re-index automatically when the embedding model or chunking pipeline changes.

**Tooling**
- `npm run eval` gained `--embedder`, `--weights`, `--no-rewrite` and `--k` options for model and strategy comparisons.
- `npm run check:api` tests whichever embedding backend is configured.

## 2.0.0 (December 2026)

Complete rewrite of the original prototype.

- API keys moved server-side (API route handlers); the browser never sees them.
- Hybrid retrieval: vector search + BM25 fused with Reciprocal Rank Fusion.
- Conversational query rewriting and multi-query search.
- Sentence-aware chunking with overlap and page metadata.
- Numbered citations linked to the source passage and a rendering of the original PDF page.
- Answers from DeepSeek or Gemini, streamed.
- Redesigned UI: light/dark theme, drag and drop anywhere, per-document search toggles, progress bars, stop/copy/retry, mobile layout.
- IndexedDB persistence with separate stores (the original saved all embeddings on every streamed token).
- Evaluation CLI (Hit@k, Precision@k, Recall@k, MRR, answer similarity, latency), unit tests and CI.
