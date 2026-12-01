import { describe, expect, it } from "vitest";
import { normalizeMath } from "../src/rag/markdown";

describe("normalizeMath", () => {
  it("converts \\( inline \\) math to $inline$", () => {
    expect(normalizeMath("where \\(y\\) is the output")).toBe("where $y$ is the output");
  });

  it("converts \\[ block \\] math to $$ blocks", () => {
    expect(normalizeMath("form:\n\\[ y = f(x) + \\varepsilon \\]\nso")).toBe("form:\n\n$$\ny = f(x) + \\varepsilon\n$$\n\nso");
  });

  it("leaves $ math, plain brackets and code untouched", () => {
    const text = "Already $x^2$ and [1] and `\\(not math\\)`";
    expect(normalizeMath(text)).toBe(text);
  });
});
