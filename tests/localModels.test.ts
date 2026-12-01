import { describe, expect, it } from "vitest";
import { DEFAULT_LOCAL_MODEL, LOCAL_MODELS, localModelSpec, withPrefix } from "../src/rag/localModels";

describe("local embedding models", () => {
  it("defaults to a known model and falls back for unknown ids", () => {
    expect(LOCAL_MODELS[DEFAULT_LOCAL_MODEL]).toBeDefined();
    expect(localModelSpec("does/not-exist").id).toBe(DEFAULT_LOCAL_MODEL);
  });

  it("adds the query instruction for BGE queries but not for passages", () => {
    const bge = localModelSpec("Xenova/bge-small-en-v1.5");
    expect(withPrefix(bge, "What is BM25?", "query")).toBe(
      "Represent this sentence for searching relevant passages: What is BM25?",
    );
    expect(withPrefix(bge, "BM25 is a ranking function.", "document")).toBe("BM25 is a ranking function.");
  });

  it("uses the query:/passage: format for E5", () => {
    const e5 = localModelSpec("Xenova/multilingual-e5-small");
    expect(withPrefix(e5, "x", "query")).toBe("query: x");
    expect(withPrefix(e5, "x", "document")).toBe("passage: x");
  });
});
