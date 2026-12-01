import { describe, expect, it } from "vitest";
import { chunkDocument, chunkPage, cleanPdfText, splitSentences, stripRepeatedLines } from "../src/rag/chunker";

const sentence = (i: number) => `This is sentence number ${i} about retrieval augmented generation and chunking.`;

describe("cleanPdfText", () => {
  it("re-joins words hyphenated across line breaks and collapses whitespace", () => {
    expect(cleanPdfText("The algo-\nrithm   is\n\nfast.")).toBe("The algorithm is fast.");
  });

  it("keeps real hyphenated compounds", () => {
    expect(cleanPdfText("state-of-the-art model")).toBe("state-of-the-art model");
  });
});

describe("splitSentences", () => {
  it("splits on sentence punctuation", () => {
    expect(splitSentences("First one. Second one! Third? Yes.")).toEqual(["First one.", "Second one!", "Third?", "Yes."]);
  });

  it("does not split after common abbreviations", () => {
    expect(splitSentences("Use a metric, e.g. Precision at k. Then report it.")).toEqual([
      "Use a metric, e.g. Precision at k.",
      "Then report it.",
    ]);
  });
});

describe("chunkPage", () => {
  const text = Array.from({ length: 40 }, (_, i) => sentence(i)).join(" ");
  const chunks = chunkPage(text, { targetSize: 400, maxSize: 600, overlap: 100, minLetters: 10 });

  it("produces chunks close to the target size and never above the maximum", () => {
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(600);
  });

  it("never cuts a sentence in half", () => {
    for (const c of chunks) {
      expect(c.startsWith("This is sentence")).toBe(true);
      expect(c.endsWith("chunking.")).toBe(true);
    }
  });

  it("overlaps consecutive chunks", () => {
    for (let i = 1; i < chunks.length; i++) {
      const lastSentenceOfPrev = splitSentences(chunks[i - 1]!).at(-1)!;
      expect(chunks[i]!.startsWith(lastSentenceOfPrev)).toBe(true);
    }
  });

  it("hard-splits a single giant sentence on word boundaries", () => {
    const giant = Array.from({ length: 400 }, () => "word").join(" ");
    const pieces = chunkPage(giant, { targetSize: 400, maxSize: 600, overlap: 0, minLetters: 10 });
    expect(pieces.length).toBeGreaterThan(1);
    for (const p of pieces) expect(p.split(" ").every((w) => w === "word")).toBe(true);
  });

  it("drops noise like lone page numbers", () => {
    expect(chunkPage("  12  ")).toEqual([]);
  });
});

describe("stripRepeatedLines", () => {
  it("removes running headers/footers that repeat across pages, ignoring page numbers", () => {
    const pages = [1, 2, 3, 4].map((n) => ({
      page: n,
      text: `Course Notes  Page ${n}\nUnique content of page ${n} about topic ${"abcd"[n - 1]}.\n`,
    }));
    const cleaned = stripRepeatedLines(pages);
    for (const p of cleaned) {
      expect(p.text).not.toContain("Course Notes");
      expect(p.text).toContain(`Unique content of page ${p.page}`);
    }
  });

  it("leaves short documents untouched", () => {
    const pages = [{ page: 1, text: "Header\nA" }, { page: 2, text: "Header\nB" }];
    expect(stripRepeatedLines(pages)).toEqual(pages);
  });
});

describe("chunkDocument", () => {
  it("keeps page numbers and assigns stable, unique ids", () => {
    const chunks = chunkDocument("doc1", "notes.pdf", [
      { page: 1, text: "Page one talks about embeddings and vectors in detail." },
      { page: 2, text: "Page two talks about keyword search with the BM25 ranking function." },
    ]);
    expect(chunks.map((c) => c.page)).toEqual([1, 2]);
    expect(chunks.map((c) => c.id)).toEqual(["doc1#0", "doc1#1"]);
    expect(chunks.every((c) => c.documentName === "notes.pdf")).toBe(true);
  });
});
