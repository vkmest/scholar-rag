import { describe, expect, it } from "vitest";
import { dot, l2normalize, reciprocalRankFusion, retrieve } from "../src/rag/retrieval";
import type { EmbeddedChunk } from "../src/types";

const chunk = (id: string, text: string, vec: number[], page = 1): EmbeddedChunk => ({
  id,
  documentId: "d",
  documentName: "doc.pdf",
  page,
  index: 0,
  text,
  embedding: l2normalize(vec),
  embeddingModel: "test",
});

describe("vector math", () => {
  it("normalises to unit length so dot product equals cosine similarity", () => {
    const v = l2normalize([3, 4]);
    expect(v[0]).toBeCloseTo(0.6);
    expect(v[1]).toBeCloseTo(0.8);
    expect(dot(v, v)).toBeCloseTo(1);
  });
});

describe("reciprocalRankFusion", () => {
  it("rewards documents that rank well in several lists", () => {
    const fused = reciprocalRankFusion([
      { ranking: [{ id: "x", score: 9 }, { id: "y", score: 8 }] },
      { ranking: [{ id: "y", score: 0.9 }, { id: "z", score: 0.8 }] },
    ]);
    expect(fused[0]?.id).toBe("y");
    expect(fused.map((f) => f.id).sort()).toEqual(["x", "y", "z"]);
  });

  it("uses 1 / (k + rank)", () => {
    const [only] = reciprocalRankFusion([{ ranking: [{ id: "a", score: 1 }] }], 60);
    expect(only?.score).toBeCloseTo(1 / 61);
  });
});

describe("retrieve", () => {
  const chunks = [
    chunk("c1", "Embeddings map text to dense vectors.", [1, 0, 0], 3),
    chunk("c2", "BM25 handles rare exact terms such as HNSW.", [0, 1, 0], 4),
    chunk("c3", "Unrelated text about cooking pasta.", [0, 0, 1], 9),
  ];
  const query = [l2normalize([0.9, 0.1, 0])];

  it("hybrid mode surfaces both the semantic match and the keyword match", () => {
    const { sources } = retrieve(["what is HNSW"], query, chunks, { topK: 2 });
    expect(sources.map((s) => s.chunkId).sort()).toEqual(["c1", "c2"]);
    expect(sources.map((s) => s.n)).toEqual([1, 2]);
  });

  it("vector mode ignores keywords", () => {
    const { sources } = retrieve(["what is HNSW"], query, chunks, { topK: 1, mode: "vector" });
    expect(sources[0]?.chunkId).toBe("c1");
  });

  it("keyword mode ignores vectors", () => {
    const { sources } = retrieve(["what is HNSW"], query, chunks, { topK: 1, mode: "keyword" });
    expect(sources[0]?.chunkId).toBe("c2");
  });

  it("returns page numbers for citations", () => {
    const { sources } = retrieve(["pasta"], [l2normalize([0, 0, 1])], chunks, { topK: 1 });
    expect(sources[0]).toMatchObject({ page: 9, documentName: "doc.pdf" });
  });
});
