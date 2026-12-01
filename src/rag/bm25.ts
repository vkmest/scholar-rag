/**
 * Okapi BM25 keyword search. Complements embeddings: dense vectors capture
 * meaning, BM25 catches exact terms (names, symbols, rare technical words such
 * as "Ridge", "ANOVA", "β0") that embeddings often blur.
 */

const STOPWORDS = new Set(
  `a an and are as at be been being but by can could did do does for from had has have how i if in into is it its
  of on or our so such than that the their them then there these they this those to was we were what when where
  which while who whom why will with would you your about above after again against all am any because before
  below between both during each few further here just more most no nor not only other out over own same should
  some too under until up very`.split(/\s+/),
);

/** Very light stemming: enough to match "models" with "model" and "studies" with "study". */
const stem = (token: string) => {
  if (token.length <= 3 || /\d/.test(token)) return token;
  if (token.endsWith("ies") && token.length > 4) return `${token.slice(0, -3)}y`;
  if (token.endsWith("sses")) return token.slice(0, -2);
  if (token.endsWith("s") && !token.endsWith("ss") && !token.endsWith("us") && !token.endsWith("is")) return token.slice(0, -1);
  return token;
};

export const tokenize = (text: string): string[] =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // strip diacritics: "č" -> "c"
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map(stem);

export interface Bm25Doc {
  id: string;
  text: string;
}

export interface ScoredId {
  id: string;
  score: number;
}

export class Bm25Index {
  private readonly termFreqs: Map<string, number>[] = [];
  private readonly docLengths: number[] = [];
  private readonly docFreq = new Map<string, number>();
  private readonly ids: string[] = [];
  private readonly avgLength: number;

  constructor(
    docs: Bm25Doc[],
    private readonly k1 = 1.5,
    private readonly b = 0.75,
  ) {
    let total = 0;
    for (const doc of docs) {
      const tokens = tokenize(doc.text);
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const t of tf.keys()) this.docFreq.set(t, (this.docFreq.get(t) ?? 0) + 1);
      this.termFreqs.push(tf);
      this.docLengths.push(tokens.length);
      this.ids.push(doc.id);
      total += tokens.length;
    }
    this.avgLength = docs.length ? total / docs.length : 0;
  }

  get size() {
    return this.ids.length;
  }

  private idf(term: string) {
    const n = this.ids.length;
    const df = this.docFreq.get(term) ?? 0;
    return Math.log(1 + (n - df + 0.5) / (df + 0.5));
  }

  search(query: string, limit = 50): ScoredId[] {
    const terms = [...new Set(tokenize(query))];
    if (!terms.length || !this.ids.length) return [];

    const results: ScoredId[] = [];
    for (let i = 0; i < this.ids.length; i++) {
      const tf = this.termFreqs[i]!;
      const lengthNorm = 1 - this.b + this.b * (this.docLengths[i]! / (this.avgLength || 1));
      let score = 0;
      for (const term of terms) {
        const f = tf.get(term);
        if (!f) continue;
        score += this.idf(term) * ((f * (this.k1 + 1)) / (f + this.k1 * lengthNorm));
      }
      if (score > 0) results.push({ id: this.ids[i]!, score });
    }
    return results.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}
