import { describe, expect, it } from "vitest";
import { readPdfFile } from "../scripts/lib/node-pdf";
import { chunkDocument } from "../src/rag/chunker";

describe("sample PDF ingestion (end-to-end, no network)", () => {
  it("extracts all 6 pages and chunks them with correct page numbers", async () => {
    const pages = await readPdfFile("public/samples/rag-lecture-notes.pdf");
    expect(pages).toHaveLength(6);
    expect(pages[3]!.text).toContain("Reciprocal Rank Fusion");

    const chunks = chunkDocument("sample", "rag-lecture-notes.pdf", pages);
    expect(chunks.length).toBeGreaterThanOrEqual(6);
    expect(new Set(chunks.map((c) => c.page))).toEqual(new Set([1, 2, 3, 4, 5, 6]));
    const rrf = chunks.find((c) => c.text.includes("commonly set to 60"));
    expect(rrf?.page).toBe(4);
  });
});

describe("sample PDF cleanup", () => {
  it("drops the running footer from every chunk", async () => {
    const pages = await readPdfFile("public/samples/rag-lecture-notes.pdf");
    const chunks = chunkDocument("sample", "rag-lecture-notes.pdf", pages);
    for (const c of chunks) expect(c.text).not.toMatch(/Lecture Notes\s+Page \d/);
  });
});
