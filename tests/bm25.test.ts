import { describe, expect, it } from "vitest";
import { Bm25Index, tokenize } from "../src/rag/bm25";

describe("tokenize", () => {
  it("lowercases, strips diacritics, removes stopwords and lightly stems", () => {
    expect(tokenize("The Models of Šibenik studies")).toEqual(["model", "sibenik", "study"]);
  });
});

describe("Bm25Index", () => {
  const index = new Bm25Index([
    { id: "a", text: "Ridge regression adds an L2 penalty to reduce multicollinearity problems." },
    { id: "b", text: "Linear regression models describe an output variable using input variables." },
    { id: "c", text: "Cats are small domesticated animals." },
  ]);

  it("ranks the document containing the rare exact term first", () => {
    expect(index.search("What problem does Ridge regression address?")[0]?.id).toBe("a");
  });

  it("returns nothing for unrelated queries", () => {
    expect(index.search("quantum chromodynamics")).toEqual([]);
  });

  it("prefers documents that match more query terms", () => {
    const ids = index.search("linear regression input variables").map((r) => r.id);
    expect(ids[0]).toBe("b");
    expect(ids).not.toContain("c");
  });
});
