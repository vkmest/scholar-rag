import { describe, expect, it } from "vitest";
import { extractCitations, linkCitations } from "../src/rag/citations";

describe("citations", () => {
  it("extracts single, grouped and repeated citations in order", () => {
    expect(extractCitations("A [2]. B [1, 3]. C [2][4].")).toEqual([2, 1, 3, 4]);
  });

  it("links only citations that match real sources", () => {
    expect(linkCitations("Fact [1]. Other [7].", new Set([1, 2]))).toBe("Fact [1](#cite-1). Other [7].");
  });

  it("expands grouped citations into separate links", () => {
    expect(linkCitations("See [1, 2].", new Set([1, 2]))).toBe("See [1](#cite-1)[2](#cite-2).");
  });

  it("leaves math, code and existing markdown links alone", () => {
    const text = "Interval $x \\in [0, 1]$ and `arr[1]` and [docs](https://x.y) [1]";
    expect(linkCitations(text, new Set([0, 1]))).toBe(
      "Interval $x \\in [0, 1]$ and `arr[1]` and [docs](https://x.y) [1](#cite-1)",
    );
  });
});
