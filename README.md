# ScholarRAG: chat with your academic PDFs

[![CI](https://github.com/vkmest/scholar-rag/actions/workflows/ci.yml/badge.svg)](https://github.com/vkmest/scholar-rag/actions/workflows/ci.yml)

**Live demo:** _coming soon_ · **Stack:** React 19 · TypeScript · Vite · Vercel Functions · Gemini Embedding 2 · Gemini / DeepSeek

Upload lecture notes, papers or textbooks and ask questions about them. Every answer is grounded in your documents and cites the exact page it came from. Click a citation to see the passage and the original PDF page.

<!-- Add a screenshot or GIF here: docs/demo.gif -->

## Features

- **Retrieval-augmented generation** over your own PDFs, with numbered citations (`[1]`, `[2]`) linked to the source passage and a rendering of the original page.
- **Hybrid search**: dense vector search (Gemini Embedding 2) and BM25 keyword search, fused with **Reciprocal Rank Fusion**. Vectors find paraphrases, BM25 finds exact terms like "Ridge", "ANOVA" or "HNSW".
- **Query rewriting**: an LLM fixes typos, resolves follow-ups ("what about *its* variance?") into standalone questions and expands them into several search queries (multi-query retrieval).
- **Conversational**: follow-up questions use the recent chat history.
- **Sentence-aware chunking** with overlap and page metadata, plus cleanup of PDF artifacts (hyphenation, whitespace).
- **Pluggable LLMs**: answers from Gemini (free tier) or DeepSeek, switchable with one env var.
- **Private by design**: PDFs, chunks and embeddings stay in the browser (IndexedDB). API keys stay on the server.
- **Streaming answers**, persistent chat history, automatic re-indexing when the embedding model changes.
- **Evaluation harness**: Hit@k, Precision@k, Recall@k, MRR, answer similarity and latency, comparing vector, keyword and hybrid retrieval on a benchmark.

## How it works

```mermaid
flowchart TB
  subgraph browser["Browser (React)"]
    pdf["PDF upload"] --> extract["pdf.js text extraction"]
    extract --> chunk["Sentence-aware chunking + page metadata"]
    chunk --> store[("IndexedDB: chunks + vectors")]
    q["Question + chat history"] --> hybrid["Hybrid retrieval: vectors + BM25 fused with RRF"]
    store --> hybrid
    hybrid --> ui["Streamed answer with clickable citations"]
  end
  subgraph server["Vercel Functions (API keys stay here)"]
    embed["/api/embed: Gemini Embedding 2"]
    rewrite["/api/rewrite: query rewriting"]
    answer["/api/answer: Gemini or DeepSeek"]
  end
  chunk -. embed chunks .-> embed
  q -. rewrite + embed queries .-> rewrite
  hybrid -. top-k numbered passages .-> answer
  answer -. token stream .-> ui
```

| Step | What happens | Why |
|---|---|---|
| **Extract** | pdf.js reads the text layer page by page; hyphenation and whitespace are cleaned up. | Page-level text is what makes page citations possible. |
| **Chunk** | Pages are split on sentence boundaries into ~900-character chunks with ~180 characters of overlap. Chunks never cross pages. | Small enough for precise matching, large enough to carry context. Overlap means a sentence on a boundary is never lost. |
| **Embed** | Chunks are embedded with `gemini-embedding-2` (768 dims) using its asymmetric document format `title: … \| text: …`. | Matching query/document formats measurably improve retrieval for this model. |
| **Rewrite** | The LLM turns the latest message plus chat history into a standalone question and 2–3 search queries. | Fixes typos, resolves "it/that", and adds the technical terms a textbook would use. |
| **Retrieve** | Each query gets a vector ranking and a BM25 ranking. All rankings are fused with RRF (`Σ 1/(60 + rank)`) and the top 6 passages are kept. | Cosine and BM25 scores live on different scales, and RRF needs only ranks. Hybrid search is more robust than either method alone. |
| **Generate** | Passages are numbered `[1]…[6]`. The LLM must answer only from them, cite every claim, and say so when the documents don't contain the answer. The answer is streamed to the UI. | Grounding plus refusal instructions are the main defense against hallucination. Numbered citations are easy to verify. |

## Evaluation

`npm run eval` runs the same chunking, rewriting and retrieval code against a benchmark of questions with known answer pages ([`evaluation/benchmarks`](evaluation/benchmarks)), and compares three retrieval strategies:

<!-- EVAL_RESULTS_START -->
_Run `npm run eval` to generate results; they are saved to `evaluation/results/`._
<!-- EVAL_RESULTS_END -->

Version 1 of this project (plain vector search, fixed 1000-character chunks, `text-embedding-004`) reached **Precision@3 = 0.60** and a mean answer similarity of **0.72** on a 16-question course-material benchmark.

## Getting started

**Requirements:** Node.js 22+ and a free Google AI Studio API key. A DeepSeek key is optional.

```bash
git clone https://github.com/vkmest/scholar-rag.git
cd scholar-rag
npm install
cp .env.example .env.local      # then put your key(s) into .env.local
npm run check:api               # verifies keys + model names
npm run dev                     # http://localhost:5173
```

The dev server also serves the `/api/*` functions, so the Vercel CLI is not needed locally.

| Command | What it does |
|---|---|
| `npm run dev` | App + API on http://localhost:5173 |
| `npm test` | Unit tests (chunking, BM25, RRF, citations, PDF extraction) |
| `npm run typecheck` | TypeScript, strict mode |
| `npm run check:api` | Live check of embeddings, rewriting and streaming with your keys |
| `npm run eval` | Benchmark evaluation (add `-- --no-answers` for retrieval only) |
| `npm run build` | Production build |

### Configuration

| Variable | Default | |
|---|---|---|
| `GEMINI_API_KEY` | (required) | [Google AI Studio](https://aistudio.google.com/apikey). The free tier works. |
| `DEEPSEEK_API_KEY` | (none) | Optional. When set, DeepSeek writes the answers. |
| `LLM_PROVIDER` | `auto` | `auto`, `gemini` or `deepseek` |
| `GEMINI_EMBED_MODEL` / `GEMINI_EMBED_DIMS` | `gemini-embedding-2` / `768` | |
| `GEMINI_CHAT_MODEL` | `gemini-3.5-flash-lite` | |
| `DEEPSEEK_MODEL` | `deepseek-v4-flash` | `npm run check:api` lists the models your key can use |
| `RATE_LIMIT_PER_MINUTE` | `40` | Per-IP limit for the public demo |

## Deploying to Vercel

1. Push the repo to GitHub and import it at [vercel.com/new](https://vercel.com/new). The framework (Vite) is detected automatically.
2. Add `GEMINI_API_KEY` (and optionally `DEEPSEEK_API_KEY`) under **Settings → Environment Variables**.
3. Deploy. Files in `api/` become serverless functions. No database is needed, because user data lives in each visitor's browser.

For a public demo, keep the DeepSeek balance small and consider adding a Vercel Firewall rate-limit rule for `/api/*`.

## Project structure

```
api/            Vercel Functions: thin entry points (embed, rewrite, answer, health)
server/         Server-only code: config, Gemini + DeepSeek clients, prompts, validation, rate limiting
src/rag/        Pure, tested RAG logic: chunker, BM25, retrieval + RRF, citations, PDF text extraction
src/services/   Browser services: API client, pdf.js, IndexedDB storage, pipeline orchestration
src/components/ React UI: sidebar, chat, message rendering, source panel with page preview
scripts/        Evaluation CLI, API smoke test, sample PDF generator
evaluation/     Benchmarks (questions, reference answers, answer pages) and results
tests/          Vitest unit tests
```

## Roadmap

- Re-ranking of the top 20 candidates with a cross-encoder or an LLM judge
- LLM-as-a-judge faithfulness scoring in the evaluation
- OCR for scanned PDFs
- Highlighting the cited passage on the rendered PDF page

## License

MIT © Vittorio Vicević
