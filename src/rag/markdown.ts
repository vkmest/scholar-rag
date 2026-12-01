/**
 * LLMs write math in different notations. remark-math only understands
 * $inline$ and $$block$$, but models like DeepSeek often emit \( inline \)
 * and \[ block \]. This converts the latter so formulas always render.
 * Code spans and code blocks are left untouched.
 */
const CODE_RE = /(```[\s\S]*?```|`[^`\n]*`)/g;

export const normalizeMath = (text: string): string =>
  text
    .split(CODE_RE)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .replace(/\\\[([\s\S]+?)\\\]/g, (_, inner: string) => `\n$$\n${inner.trim()}\n$$\n`)
            .replace(/\\\(([\s\S]+?)\\\)/g, (_, inner: string) => `$${inner.trim()}$`),
    )
    .join("");
