# ScholarRAG: chat with your academic PDFs

[![CI](https://github.com/vkmest/scholar-rag/actions/workflows/ci.yml/badge.svg)](https://github.com/vkmest/scholar-rag/actions/workflows/ci.yml)

**Live demo:** _coming soon_ · **Stack:** React 19 · TypeScript · Vite · transformers.js (on-device embeddings) · Vercel Functions · DeepSeek / Gemini

Upload lecture notes, papers or textbooks and ask questions about them. Every answer is grounded in your documents and cites the exact page it came from. Click a citation to see the passage and the original PDF page.

![ScholarRAG answering a question with page-level citations and the source page preview](docs/screenshot.jpg)

## Features

- **Retrieval-augmented generation** over your own PDFs, with numbered citations (`[1]`, `[2]`) linked to the source passage and a rendering of the original page.
- **On-device embeddings**: an open-source embedding model (BGE small, 34 MB) runs in the browser via transformers.js + WebAssembly in a Web Worker. Free, no API quota, and documents never leave the device. Gemini Embedding 2 is available as an optional backend.
- **Hybrid search**: dense vector search and BM25 keyword search, fused with **Reciprocal Rank Fusion**. Vectors find paraphrases, BM25 finds exact terms like "Ridge", "ANOVA" or "HNSW".
- **Query rewriting**: an LLM fixes typos, resolves follow-ups ("what about *its* variance?") into standalone questions and expands them into several search queries (multi-query retrieval).
- **Conversational**: follow-up questions use the recent chat history.
- **Sentence-aware chunking** with overlap and page metadata, plus cleanup of PDF artifacts (running headers/footers, hyphenation, whitespace).
- **Pluggable models**: answers from DeepSeek or Gemini, and embeddings on-device or via Gemini, each switchable with one env var.
- **Private by design**: PDFs, chunks and embeddings stay in the browser (IndexedDB). Only the few passages needed for an answer are sent to the LLM. API keys stay on the server.
- **Streaming answers** with live pipeline progress, a stop button, copy and retry, and highlighted query terms in the sources.
- **Convenient UI**: light/dark theme, drag-and-drop PDFs anywhere, per-document search toggles, progress bars, mobile layout, and `/` to focus the input.
- **Robust**: persistent library and chat, automatic re-indexing when the embedding model or chunking changes, interrupted answers can be retried, rate-limit-aware pacing for the Gemini backend, and math rendering for any LaTeX style the LLM uses.
- **Evaluation harness**: Hit@k, Precision@k, Recall@k, MRR, answer similarity and latency. It compares retrieval strategies and embedding models on benchmarks with known answer pages.

## How it works

```mermaid
flowchart TB
  subgraph browser["Browser (React)"]
    pdf["PDF upload"] --> extract["pdf.js text extraction"]
    extract --> chunk["Sentence-aware chunking + page metadata"]
    chunk --> embed["Embedding model in a Web Worker (transformers.js, WASM)"]
    embed --> store[("IndexedDB: chunks + vectors")]
    q["Question + chat history"] --> hybrid["Hybrid retrieval: vectors + BM25 fused with RRF"]
    store --> hybrid
    hybrid --> ui["Streamed answer with clickable citations"]
  end
  subgraph server["Vercel Functions (API keys stay here)"]
    rewrite["/api/rewrite: query rewriting"]
    answer["/api/answer: DeepSeek or Gemini"]
  end
  q -. rewrite .-> rewrite
  rewrite -. search queries .-> hybrid
  hybrid -. top-k numbered passages .-> answer
  answer -. token stream .-> ui
```

| Step | What happens | Why |
|---|---|---|
| **Extract** | pdf.js reads the text layer page by page. Running headers/footers, hyphenation and whitespace are cleaned up. | Page-level text is what makes page citations possible. Repeated footers would otherwise pollute every chunk. |
| **Chunk** | Pages are split on sentence boundaries into ~900-character chunks with ~180 characters of overlap. Chunks never cross pages. | Small enough for precise matching, large enough to carry context. Overlap means a sentence on a boundary is never lost. |
| **Embed** | Chunks are embedded in the browser by `bge-small-en-v1.5` (384 dims, quantized ONNX, downloaded once and cached) in a Web Worker. Queries get the model's retrieval instruction prefix. With cross-origin isolation, WebAssembly runs multi-threaded: a 126-page PDF indexes in about 45 s. | No API quota (Gemini's free tier allows only 100 texts/min and 1,000/day), no cost, and the text stays on the device. The model was chosen by benchmark (see below). |
| **Rewrite** | The LLM turns the latest message plus chat history into a standalone question and 2–3 search queries. | Fixes typos, resolves "it/that", and adds the technical terms a textbook would use. |
| **Retrieve** | Each query gets a vector ranking and a BM25 ranking. All rankings are fused with RRF (`Σ 1/(60 + rank)`) and the top 6 passages are kept. | Cosine and BM25 scores live on different scales, and RRF needs only ranks. Hybrid search is more robust than either method alone. |
| **Generate** | Passages are numbered `[1]…[6]`. The LLM must answer only from them, cite every claim, and say so when the documents don't contain the answer. The answer is streamed to the UI. | Grounding plus refusal instructions are the main defense against hallucination. Numbered citations are easy to verify. |

## Evaluation

`npm run eval` runs the same chunking, rewriting and retrieval code as the app against benchmarks of questions with known answer pages ([`evaluation/benchmarks`](evaluation/benchmarks)). It compares retrieval strategies, and with `--embedder`, embedding models.

**Course lecture notes** (126 pages, 297 chunks, 10 questions; the PDF is course material and not in the repo). On-device `bge-small-en-v1.5`, answers by `deepseek-flash`, top-k = 6:

| Strategy | Hit@6 | Recall@6 | MRR |
|---|---|---|---|
| vector | 1.00 | 0.90 | 0.800 |
| keyword (BM25) | 0.90 | 0.85 | 0.692 |
| **hybrid (RRF)** | **1.00** | **0.95** | **0.875** |

Answers: mean similarity to the reference answer **0.84**, latency **p50 3.4 s / p95 4.5 s**.

**Choosing the embedding model** (same document, one run each):

| Model | Download | Vector MRR | Hybrid MRR | Embedding time (Node, CPU) |
|---|---|---|---|---|
| **bge-small-en-v1.5** (default) | 34 MB | **0.867** | **0.825** | 17 s |
| snowflake-arctic-embed-xs | 23 MB | 0.817 | 0.733 | 9 s |
| multilingual-e5-small | 118 MB | 0.670 | 0.767 | 22 s |

**Honest notes**
- With 10 questions, scores move by about ±0.07 MRR between runs, because the LLM rewrites the search queries slightly differently each time. Hybrid and vector search are effectively tied on this document. Keyword search alone is clearly weaker.
- Query rewriting did not improve retrieval on these benchmarks. Their questions are clean and self-contained, while rewriting is aimed at typos and follow-up questions.
- On the bundled 6-page sample (16 questions) every strategy finds a relevant page (Hit@6 = 1.0), so the metrics saturate. Full per-question output is in [`evaluation/results`](evaluation/results).
- Gemini Embedding 2 couldn't be benchmarked on the long document: the free tier's daily limit (1,000 texts) was reached, which is also why on-device embeddings became the default.

## Getting started

**Requirements:** Node.js 22+ and **one** API key for the answering LLM: DeepSeek (cheap) or Google AI Studio (free tier). Embeddings run in the browser and need no key.

```bash
git clone https://github.com/vkmest/scholar-rag.git
cd scholar-rag
npm install
cp .env.example .env.local      # then put your key into .env.local
npm run check:api               # verifies keys, models and the embedding model
npm run dev                     # http://localhost:5173
```

The dev server also serves the `/api/*` functions, so the Vercel CLI is not needed locally. In dev, the embedding model runs single-threaded. `npm run build && npm run preview` serves the production build with cross-origin isolation (multi-threaded, about 2.5x faster), the same as on Vercel.

| Command | What it does |
|---|---|
| `npm run dev` | App + API on http://localhost:5173 |
| `npm test` | Unit tests (chunking, BM25, RRF, citations, math rendering, rate pacing, PDF extraction) |
| `npm run typecheck` | TypeScript, strict mode |
| `npm run check:api` | Live check of embeddings, rewriting and streaming with your keys |
| `npm run eval` | Benchmark evaluation. Options: `--no-answers`, `--no-rewrite`, `--embedder <model or gemini>`, `--weights 0.5`, `--k 3` |
| `npm run build` | Production build |

### Configuration

| Variable | Default | |
|---|---|---|
| `DEEPSEEK_API_KEY` | (none) | Answers by DeepSeek. One of the two keys is required. |
| `GEMINI_API_KEY` | (none) | Answers by Gemini, or embeddings with `EMBEDDING_PROVIDER=gemini` |
| `LLM_PROVIDER` | `auto` | `auto` (DeepSeek if its key is set), `deepseek` or `gemini` |
| `EMBEDDING_PROVIDER` | `browser` | `browser` (on-device, free) or `gemini` |
| `LOCAL_EMBED_MODEL` | `Xenova/bge-small-en-v1.5` | Or `Xenova/multilingual-e5-small` for non-English documents |
| `DEEPSEEK_MODEL` | `deepseek-flash` | `npm run check:api` lists the models your key can use |
| `GEMINI_CHAT_MODEL` | `gemini-3.5-flash-lite` | |
| `GEMINI_EMBED_MODEL` / `GEMINI_EMBED_DIMS` / `GEMINI_EMBED_RPM` | `gemini-embedding-2` / `768` / `100` | Gemini embedding backend; the app paces itself to the per-minute quota |
| `RATE_LIMIT_PER_MINUTE` | `40` | Per-IP limit for the public demo |

## Deploying to Vercel

1. Push the repo to GitHub and import it at [vercel.com/new](https://vercel.com/new). The framework (Vite) is detected automatically.
2. Add `DEEPSEEK_API_KEY` (or `GEMINI_API_KEY`) under **Settings → Environment Variables**.
3. Deploy. Files in `api/` become serverless functions, and `vercel.json` sets the cross-origin isolation headers for fast multi-threaded embeddings. No database is needed, because user data lives in each visitor's browser.

For a public demo, keep the DeepSeek balance small and consider adding a Vercel Firewall rate-limit rule for `/api/*`.

## Project structure

```
api/            Vercel Functions: thin entry points (embed, rewrite, answer, health)
server/         Server-only code: config, Gemini + DeepSeek clients, prompts, validation, rate limiting
src/rag/        Pure, tested RAG logic: chunker, BM25, retrieval + RRF, citations, math normalization, local model specs
src/workers/    Web Worker that runs the embedding model (transformers.js)
src/services/   Browser services: embedders, API client with rate pacing, pdf.js, IndexedDB, pipeline
src/hooks/      React state: document library, chat, theme
src/components/ React UI: sidebar, chat, message rendering, source panel with page preview
scripts/        Evaluation CLI, API smoke test, sample PDF generator
evaluation/     Benchmarks (questions, reference answers, answer pages) and results
tests/          Vitest unit tests
```

## Roadmap

- Re-ranking of the top 20 candidates with a small cross-encoder (also on-device)
- A larger benchmark (50+ questions over several documents) for statistically meaningful comparisons
- LLM-as-a-judge faithfulness scoring in the evaluation
- OCR for scanned PDFs
- Highlighting the cited passage on the rendered PDF page

## License

MIT © Vittorio Vicević
