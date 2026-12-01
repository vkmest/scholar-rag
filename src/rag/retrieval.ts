import type { EmbeddedChunk, Source } from "../types";
import { Bm25Index, type ScoredId } from "./bm25";

export type RetrievalMode = "hybrid" | "vector" | "keyword";

export interface RetrievalOptions {
  mode: RetrievalMode;
  /** Number of passages handed to the LLM. */
  topK: number;
  /** Candidates taken from each ranked list before fusion. */
  candidates: number;
  /** Reciprocal Rank Fusion constant (60 is the value from the original RRF paper). */
  rrfK: number;
  /** Weight of keyword (BM25) lists relative to vector lists in the fusion. */
  keywordWeight: number;
}

export const DEFAULT_RETRIEVAL_OPTIONS: RetrievalOptions = {
  mode: "hybrid",
  topK: 6,
  candidates: 40,
  rrfK: 60,
  keywordWeight: 1,
};

/** Dot product. Embeddings are L2-normalised, so this equals cosine similarity. */
export const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let sum = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) sum += a[i]! * b[i]!;
  return sum;
};

export const l2normalize = (v: ArrayLike<number>): Float32Array => {
  let norm = 0;
  for (let i = 0; i < v.length; i++) norm += v[i]! * v[i]!;
  norm = Math.sqrt(norm) || 1;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i]! / norm;
  return out;
};

export const vectorSearch = (query: ArrayLike<number>, chunks: EmbeddedChunk[], limit: number): ScoredId[] =>
  chunks
    .map((c) => ({ id: c.id, score: dot(query, c.embedding) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

/**
 * Reciprocal Rank Fusion: combines several ranked lists without needing their
 * scores to be comparable (cosine similarity vs. BM25 are on different scales).
 *   score(d) = Σ weight / (k + rank_in_list(d))
 */
export const reciprocalRankFusion = (lists: { ranking: ScoredId[]; weight?: number }[], k = 60): ScoredId[] => {
  const fused = new Map<string, number>();
  for (const { ranking, weight = 1 } of lists) {
    ranking.forEach((item, rank) => fused.set(item.id, (fused.get(item.id) ?? 0) + weight / (k + rank + 1)));
  }
  return [...fused.entries()].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score);
};

/** Caches the BM25 index for a given set of chunks (rebuilt only when chunks change). */
let cachedIndex: { key: string; index: Bm25Index } | null = null;

const bm25For = (chunks: EmbeddedChunk[]) => {
  const key = `${chunks.length}:${chunks[0]?.id}:${chunks[chunks.length - 1]?.id}`;
  if (cachedIndex?.key !== key) {
    cachedIndex = { key, index: new Bm25Index(chunks.map((c) => ({ id: c.id, text: `${c.documentName} ${c.text}` }))) };
  }
  return cachedIndex.index;
};

export interface RetrievalResult {
  sources: Source[];
  /** Highest cosine similarity of any retrieved chunk to any query. */
  bestSimilarity: number;
}

/**
 * Multi-query hybrid retrieval.
 * For every search query we produce a vector ranking and a BM25 ranking,
 * then fuse all of them with RRF and keep the top K passages.
 */
export const retrieve = (
  queries: string[],
  queryEmbeddings: ArrayLike<number>[],
  chunks: EmbeddedChunk[],
  options: Partial<RetrievalOptions> = {},
): RetrievalResult => {
  const opts = { ...DEFAULT_RETRIEVAL_OPTIONS, ...options };
  if (!chunks.length) return { sources: [], bestSimilarity: 0 };

  const lists: { ranking: ScoredId[]; weight?: number }[] = [];
  if (opts.mode !== "keyword") {
    for (const qe of queryEmbeddings) lists.push({ ranking: vectorSearch(qe, chunks, opts.candidates) });
  }
  if (opts.mode !== "vector") {
    const index = bm25For(chunks);
    for (const q of queries) {
      const ranking = index.search(q, opts.candidates);
      if (ranking.length) lists.push({ ranking, weight: opts.keywordWeight });
    }
  }

  const byId = new Map(chunks.map((c) => [c.id, c]));
  const fused = reciprocalRankFusion(lists, opts.rrfK).slice(0, opts.topK);

  let bestSimilarity = 0;
  const sources: Source[] = fused.map((item, i) => {
    const chunk = byId.get(item.id)!;
    for (const qe of queryEmbeddings) bestSimilarity = Math.max(bestSimilarity, dot(qe, chunk.embedding));
    return {
      n: i + 1,
      chunkId: chunk.id,
      documentId: chunk.documentId,
      documentName: chunk.documentName,
      page: chunk.page,
      text: chunk.text,
      score: item.score,
    };
  });

  return { sources, bestSimilarity };
};
