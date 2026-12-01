/**
 * The LLM cites sources as [1], [2][3] or [1, 3]. These helpers find those
 * markers so the UI can turn them into clickable chips.
 */

// "[1]", "[2, 3]", "[1; 4]" — but not markdown links "[text](url)" or "[1](...)".
const CITATION_RE = /\[(\d{1,2}(?:\s*[,;]\s*\d{1,2})*)\](?!\()/g;

// Segments where brackets mean something else: math ($[0,1]$ is an interval) and code.
const PROTECTED_RE = /(\$\$[\s\S]*?\$\$|\$[^$\n]+\$|```[\s\S]*?```|`[^`\n]*`)/g;

export const CITE_HREF_PREFIX = "#cite-";

/** Returns the distinct source numbers cited in the text, in order of first appearance. */
export const extractCitations = (text: string): number[] => {
  const seen = new Set<number>();
  const plain = text.replace(PROTECTED_RE, " ");
  for (const match of plain.matchAll(CITATION_RE)) {
    for (const n of match[1]!.split(/[,;]/)) seen.add(Number(n.trim()));
  }
  return [...seen];
};

/**
 * Rewrites citation markers into markdown links so the markdown renderer can
 * show them as buttons: "[1, 2]" -> "[1](#cite-1)[2](#cite-2)".
 * Only numbers that correspond to a real source are linked; math and code are left untouched.
 */
export const linkCitations = (text: string, validNumbers: Set<number>): string =>
  text
    .split(PROTECTED_RE)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(CITATION_RE, (whole, group: string) => {
            const nums = group.split(/[,;]/).map((n) => Number(n.trim()));
            if (!nums.every((n) => validNumbers.has(n))) return whole;
            return nums.map((n) => `[${n}](${CITE_HREF_PREFIX}${n})`).join("");
          }),
    )
    .join("");
