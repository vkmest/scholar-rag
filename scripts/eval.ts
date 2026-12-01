/**
 * Offline evaluation of the RAG pipeline against a benchmark of questions with
 * known answer pages. Runs the exact same chunking, query rewriting and
 * retrieval code as the web app, and compares retrieval strategies.
 *
 *   npm run eval                                  # sample benchmark, retrieval + answers
 *   npm run eval -- --no-answers                  # retrieval metrics only (cheap)
 *   npm run eval -- --benchmark evaluation/benchmarks/benchmark-AMRC.json --docs path/to/pdfs
 *   npm run eval -- --embedder gemini              # Gemini API embeddings instead of the local model
 *   npm run eval -- --embedder Xenova/multilingual-e5-small
 *
 * Metrics (k = number of passages given to the LLM):
 *   Hit@k       share of questions with at least one relevant passage in the top k
 *   Precision@k share of the top-k passages that come from a referenced page
 *   Recall@k    share of referenced pages that appear in the top k
 *   MRR         mean of 1 / rank of the first relevant passage
 *   Answer sim. cosine similarity between generated and reference answers, always measured
 *               with the default local model so runs with different embedders stay comparable
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { config } from "../server/config";
import { embedTexts } from "../server/gemini";
import { answerStream, rewriteQuery } from "../server/handlers";
import { parseRateLimit, upstreamStatus } from "../server/http";
import { RatePacer } from "../src/services/ratePacer";
import { chunkDocument } from "../src/rag/chunker";
import { DEFAULT_RETRIEVAL_OPTIONS, dot, l2normalize, retrieve, type RetrievalOptions } from "../src/rag/retrieval";
import type { EmbeddedChunk, Source } from "../src/types";
import { readPdfFile } from "./lib/node-pdf";
import { DEFAULT_LOCAL_MODEL, loadLocalEmbedder } from "../src/rag/localModels";

interface BenchmarkItem {
  id: string;
  question: string;
  answer: string;
  references: { document: string; pages: string }[];
}

const { values: args } = parseArgs({
  options: {
    benchmark: { type: "string", default: "evaluation/benchmarks/sample-rag-notes.json" },
    docs: { type: "string", default: "public/samples" },
    k: { type: "string", default: "6" },
    "no-answers": { type: "boolean", default: false },
    "no-rewrite": { type: "boolean", default: false },
    delay: { type: "string", default: "0" },
    embedder: { type: "string" },
    /** Extra hybrid variants with these BM25 weights, e.g. --weights 0.25,0.5 */
    weights: { type: "string", default: "" },
  },
});

const K = Number(args.k);
/** Retrieval strategies to compare. "hybrid" uses the app's default settings. */
const STRATEGIES: { name: string; options: Partial<RetrievalOptions> }[] = [
  { name: "vector", options: { mode: "vector" } },
  { name: "keyword", options: { mode: "keyword" } },
  { name: "hybrid", options: { mode: "hybrid" } },
  ...args.weights!
    .split(",")
    .filter(Boolean)
    .map((w) => ({ name: `hybrid (BM25 weight ${w})`, options: { mode: "hybrid" as const, keywordWeight: Number(w) } })),
];
const MODES = STRATEGIES.map((s) => s.name);
type RetrievalMode = string;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retries a call on provider rate limits, waiting as long as the provider asks. */
const withRetry = async <T>(fn: () => Promise<T>, label: string): Promise<T> => {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (upstreamStatus(err) !== 429 || attempt >= 6) throw err;
      const { retryAfterSeconds, daily } = parseRateLimit(err);
      if (daily) throw err;
      console.log(`    rate limited (${label}), waiting ${retryAfterSeconds}s…`);
      await sleep(retryAfterSeconds * 1000 + 1000);
    }
  }
};

/** Gemini counts each embedded text as a request (free tier: 100/min), so embed in paced batches. */
const pacer = new RatePacer(Math.floor(config.embedRequestsPerMinute * 0.9));
const pacedEmbed = async (texts: string[], kind: "document" | "query", titles?: string[]) => {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 20) {
    const batch = texts.slice(i, i + 20);
    const wait = pacer.waitTime(batch.length);
    if (wait > 0) {
      if (texts.length > 20) console.log(`    pacing for the embedding quota: ${Math.ceil(wait / 1000)}s (${i}/${texts.length})`);
      await sleep(wait);
    }
    pacer.record(batch.length);
    out.push(...(await withRetry(() => embedTexts(batch, kind, titles?.slice(i, i + 20)), "embed")));
  }
  return out;
};

// ---- embedder: a local ONNX model (default, same as the web app) or the Gemini API ----

const embedderId = args.embedder ?? (config.embedProvider === "gemini" ? "gemini" : config.localEmbedModel);
type EmbedFn = (texts: string[], kind: "document" | "query", titles?: string[]) => Promise<number[][]>;

const localEmbed = async (modelId: string): Promise<EmbedFn> => {
  const model = await loadLocalEmbedder(modelId, { device: "cpu" });
  return async (texts, kind) => {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += 32) out.push(...(await model.embed(texts.slice(i, i + 32), kind)));
    return out;
  };
};

const embedder: EmbedFn = embedderId === "gemini" ? pacedEmbed : await localEmbed(embedderId);
const embedderLabel = embedderId === "gemini" ? `${config.embedModel} (Gemini API)` : `${embedderId} (local)`;
/** Fixed model for answer similarity, so results are comparable across embedders. */
const similarityEmbed: EmbedFn = embedderId === DEFAULT_LOCAL_MODEL ? embedder : await localEmbed(DEFAULT_LOCAL_MODEL);

// ---- page reference helpers --------------------------------------------------

const parsePages = (pages: string): [number, number][] =>
  pages
    .replace(/[—–]/g, "-")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const [a, b] = p.split("-").map((x) => Number(x.trim()));
      return [a!, b ?? a!];
    });

const isRelevant = (s: Pick<Source, "documentName" | "page">, item: BenchmarkItem) =>
  item.references.some(
    (r) => r.document === s.documentName && parsePages(r.pages).some(([a, b]) => s.page >= a && s.page <= b),
  );

const referencedPages = (item: BenchmarkItem) =>
  item.references.flatMap((r) =>
    parsePages(r.pages).flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => `${r.document}#${a + i}`)),
  );

// ---- document indexing with an on-disk embedding cache -----------------------

const CACHE_DIR = "evaluation/.cache";

const indexDocument = async (file: string): Promise<EmbeddedChunk[]> => {
  const name = path.basename(file);
  const pages = await readPdfFile(file);
  const chunks = chunkDocument(name, name, pages);
  const hash = createHash("sha256")
    .update(embedderLabel + chunks.map((c) => c.text).join("\u0000"))
    .digest("hex")
    .slice(0, 16);
  const cacheFile = path.join(CACHE_DIR, `${name}.${hash}.json`);

  let vectors: number[][];
  if (existsSync(cacheFile)) {
    vectors = JSON.parse(await readFile(cacheFile, "utf8"));
    console.log(`  ${name}: ${pages.length} pages, ${chunks.length} chunks (embeddings cached)`);
  } else {
    console.log(`  ${name}: ${pages.length} pages, ${chunks.length} chunks, embedding…`);
    const title = name.replace(/\.pdf$/i, "");
    const t0 = performance.now();
    vectors = await embedder(chunks.map((c) => c.text), "document", chunks.map(() => title));
    console.log(`  embedded in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(cacheFile, JSON.stringify(vectors));
  }
  return chunks.map((c, i) => ({ ...c, embedding: l2normalize(vectors[i]!), embeddingModel: embedderLabel }));
};

// ---- main ----------------------------------------------------------------------

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]! : NaN;
};
const f3 = (x: number) => (Number.isFinite(x) ? x.toFixed(3) : "-");

const benchmark: BenchmarkItem[] = JSON.parse(await readFile(args.benchmark!, "utf8"));
const docNames = [...new Set(benchmark.flatMap((b) => b.references.map((r) => r.document)))];

console.log(`\nBenchmark: ${args.benchmark} (${benchmark.length} questions)`);
console.log(`Embeddings: ${embedderLabel} · Answers: ${config.chatModel} · k=${K}\n`);
console.log("Indexing documents");

const chunks: EmbeddedChunk[] = [];
for (const doc of docNames) {
  const file = path.join(args.docs!, doc);
  if (!existsSync(file)) {
    console.error(`  Missing ${file}. Put the benchmark PDFs in --docs <folder>.`);
    process.exit(1);
  }
  chunks.push(...(await indexDocument(file)));
}

type Row = {
  id: string;
  question: string;
  searchQueries: string[];
  metrics: Record<RetrievalMode, { hit: number; precision: number; recall: number; rr: number; pages: string[] }>;
  answer?: string;
  answerSimilarity?: number;
  retrievalMs: number;
  generationMs?: number;
};
const rows: Row[] = [];

console.log("\nRunning questions");
for (const item of benchmark) {
  const t0 = performance.now();
  const { searchQueries } = args["no-rewrite"]
    ? { searchQueries: [item.question] }
    : await withRetry(() => rewriteQuery(item.question, []), "rewrite");
  const queryVectors = (await embedder(searchQueries, "query")).map(l2normalize);

  const metrics = {} as Row["metrics"];
  let hybridSources: Source[] = [];
  for (const { name: mode, options } of STRATEGIES) {
    const { sources } = retrieve(searchQueries, queryVectors, chunks, { ...options, topK: K });
    if (mode === "hybrid") hybridSources = sources;
    const relevantFlags = sources.map((s) => isRelevant(s, item));
    const firstRelevant = relevantFlags.indexOf(true);
    const wanted = new Set(referencedPages(item));
    const found = new Set(sources.map((s) => `${s.documentName}#${s.page}`).filter((p) => wanted.has(p)));
    metrics[mode] = {
      hit: firstRelevant >= 0 ? 1 : 0,
      precision: sources.length ? relevantFlags.filter(Boolean).length / sources.length : 0,
      recall: wanted.size ? found.size / wanted.size : 0,
      rr: firstRelevant >= 0 ? 1 / (firstRelevant + 1) : 0,
      pages: sources.map((s) => `${s.documentName}#${s.page}`),
    };
  }
  const retrievalMs = performance.now() - t0;
  const row: Row = { id: item.id, question: item.question, searchQueries, metrics, retrievalMs };

  if (!args["no-answers"]) {
    const t1 = performance.now();
    let answer = "";
    await withRetry(async () => {
      answer = "";
      const sources = hybridSources.map(({ n, documentName, page, text }) => ({ n, documentName, page, text }));
      for await (const delta of answerStream(item.question, [], sources)) answer += delta;
    }, "answer");
    row.generationMs = performance.now() - t1;
    row.answer = answer;
    const [a, b] = await similarityEmbed([answer, item.answer], "document");
    row.answerSimilarity = dot(l2normalize(a!), l2normalize(b!));
  }

  rows.push(row);
  const h = metrics.hybrid;
  console.log(
    `  ${item.id.padEnd(10)} hybrid hit=${h.hit} P=${f3(h.precision)} RR=${f3(h.rr)}` +
      (row.answerSimilarity !== undefined ? ` sim=${f3(row.answerSimilarity)}` : ""),
  );
  if (Number(args.delay)) await sleep(Number(args.delay));
}

// ---- report ----------------------------------------------------------------------

const summary = Object.fromEntries(
  MODES.map((mode) => [
    mode,
    {
      hitRate: mean(rows.map((r) => r.metrics[mode].hit)),
      precision: mean(rows.map((r) => r.metrics[mode].precision)),
      recall: mean(rows.map((r) => r.metrics[mode].recall)),
      mrr: mean(rows.map((r) => r.metrics[mode].rr)),
    },
  ]),
) as Record<RetrievalMode, { hitRate: number; precision: number; recall: number; mrr: number }>;

const sims = rows.map((r) => r.answerSimilarity).filter((x): x is number => x !== undefined);
const totals = rows.map((r) => r.retrievalMs + (r.generationMs ?? 0));

let md = `# Evaluation: ${path.basename(args.benchmark!)}\n\n`;
md += `- Date: ${new Date().toISOString().slice(0, 10)}\n- Questions: ${rows.length}\n`;
md += `- Embeddings: \`${embedderLabel}\` · Answers: \`${config.chatModel}\`\n`;
md += `- Top-k: ${K} · Query rewriting: ${args["no-rewrite"] ? "off" : "on"} · default BM25 weight: ${DEFAULT_RETRIEVAL_OPTIONS.keywordWeight}\n\n`;
md += `## Retrieval\n\n| Strategy | Hit@${K} | Precision@${K} | Recall@${K} | MRR |\n|---|---|---|---|---|\n`;
for (const mode of MODES) {
  const s = summary[mode];
  md += `| ${mode} | ${f3(s.hitRate)} | ${f3(s.precision)} | ${f3(s.recall)} | ${f3(s.mrr)} |\n`;
}
if (sims.length) {
  md += `\n## Answers (hybrid retrieval)\n\n| Metric | Value |\n|---|---|\n`;
  md += `| Mean answer similarity | ${f3(mean(sims))} |\n| Median answer similarity | ${f3(pct(sims, 50))} |\n`;
  md += `| Latency p50 | ${(pct(totals, 50) / 1000).toFixed(2)} s |\n| Latency p95 | ${(pct(totals, 95) / 1000).toFixed(2)} s |\n`;
}

const outDir = "evaluation/results";
await mkdir(outDir, { recursive: true });
const base = `${path.basename(args.benchmark!, ".json")}.${embedderId.replace(/[^a-z0-9.-]+/gi, "_")}`;
await writeFile(path.join(outDir, `${base}.json`), JSON.stringify({ summary, rows }, null, 2));
await writeFile(path.join(outDir, `${base}.md`), md);

console.log(`\n${md}`);
console.log(`Saved ${outDir}/${base}.md and .json\n`);
