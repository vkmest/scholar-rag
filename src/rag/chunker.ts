import type { Chunk, PageText } from "../types";

export interface ChunkOptions {
  /** Target chunk length in characters. */
  targetSize: number;
  /** Hard upper bound; longer sentences are split on word boundaries. */
  maxSize: number;
  /** How many characters of trailing sentences to repeat at the start of the next chunk. */
  overlap: number;
  /** Chunks with fewer letters than this are treated as noise (page numbers, headers). */
  minLetters: number;
}

export const DEFAULT_CHUNK_OPTIONS: ChunkOptions = {
  targetSize: 900,
  maxSize: 1400,
  overlap: 180,
  minLetters: 25,
};

/**
 * Cleans text extracted from a PDF page:
 * - re-joins words hyphenated across line breaks ("algo-\nrithm" -> "algorithm")
 * - removes zero-width / soft-hyphen characters
 * - collapses whitespace
 */
export const cleanPdfText = (raw: string): string =>
  raw
    .replace(/[­​-‍﻿]/g, "")
    .replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, "$1$2")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Splits text into sentences. Deliberately simple: splits after . ! ? (or a
 * closing quote/bracket following them) when the next sentence starts with an
 * uppercase letter, digit, or bracket. Common abbreviations are protected.
 */
const ABBREVIATIONS = /\b(?:e\.g|i\.e|etc|vs|cf|fig|figs|eq|eqs|sec|ch|no|vol|pp|al|approx|resp|dr|prof|mr|ms|st)\.$/i;

export const splitSentences = (text: string): string[] => {
  const parts = text.split(/(?<=[.!?]["')\]]?)\s+(?=[\p{Lu}\d(["'])/u);
  const sentences: string[] = [];
  for (const part of parts) {
    const prev = sentences[sentences.length - 1];
    if (prev !== undefined && ABBREVIATIONS.test(prev)) sentences[sentences.length - 1] = `${prev} ${part}`;
    else sentences.push(part);
  }
  return sentences.map((s) => s.trim()).filter(Boolean);
};

/** Splits an over-long piece of text on word boundaries. */
const hardSplit = (text: string, maxSize: number): string[] => {
  const out: string[] = [];
  let rest = text;
  while (rest.length > maxSize) {
    let cut = rest.lastIndexOf(" ", maxSize);
    if (cut < maxSize * 0.5) cut = maxSize;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
};

const letterCount = (s: string) => (s.match(/\p{L}/gu) ?? []).length;

/**
 * Sentence-aware chunking of a single page. Chunks never cross page
 * boundaries, so every chunk can be cited with an exact page number.
 */
export const chunkPage = (text: string, options: ChunkOptions = DEFAULT_CHUNK_OPTIONS): string[] => {
  const clean = cleanPdfText(text);
  if (!clean) return [];

  const sentences = splitSentences(clean).flatMap((s) => (s.length > options.maxSize ? hardSplit(s, options.maxSize) : [s]));

  const chunks: string[] = [];
  let current: string[] = [];
  let length = 0;

  const flush = () => {
    if (!current.length) return;
    chunks.push(current.join(" "));
    // Start the next chunk with the last sentences of this one (overlap).
    const carry: string[] = [];
    let carryLen = 0;
    for (let i = current.length - 1; i > 0; i--) {
      const s = current[i]!;
      if (carryLen + s.length > options.overlap) break;
      carry.unshift(s);
      carryLen += s.length + 1;
    }
    current = carry;
    length = carryLen;
  };

  for (const sentence of sentences) {
    if (length + sentence.length > options.targetSize && length > 0) {
      const onlyOverlap = current.length > 0 && chunks.length > 0 && length <= options.overlap;
      if (!onlyOverlap || length + sentence.length > options.maxSize) flush();
    }
    current.push(sentence);
    length += sentence.length + 1;
  }
  if (current.length) {
    const tail = current.join(" ");
    const previous = chunks[chunks.length - 1];
    // Don't emit a final chunk that is nothing but overlap of the previous one.
    if (!previous || !previous.endsWith(tail)) chunks.push(tail);
  }

  return chunks.filter((c) => letterCount(c) >= options.minLetters);
};

const lineKey = (line: string) => line.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();

/**
 * Removes running headers/footers: short lines that repeat on at least half of
 * the pages (digits are ignored, so "Page 3" and "Page 4" count as the same line).
 * They add noise to every chunk and confuse both embeddings and BM25.
 */
export const stripRepeatedLines = (pages: PageText[]): PageText[] => {
  if (pages.length < 3) return pages;
  const counts = new Map<string, number>();
  for (const { text } of pages) {
    for (const key of new Set(text.split("\n").map(lineKey))) {
      if (key.length > 2 && key.length <= 120) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const threshold = Math.max(3, Math.ceil(pages.length * 0.5));
  const repeated = new Set([...counts].filter(([, n]) => n >= threshold).map(([key]) => key));
  if (!repeated.size) return pages;
  return pages.map((p) => ({
    ...p,
    text: p.text
      .split("\n")
      .filter((line) => !repeated.has(lineKey(line)))
      .join("\n"),
  }));
};

/** Chunks every page of a document and assigns stable ids. */
export const chunkDocument = (
  documentId: string,
  documentName: string,
  pages: PageText[],
  options: ChunkOptions = DEFAULT_CHUNK_OPTIONS,
): Chunk[] => {
  const chunks: Chunk[] = [];
  for (const { page, text } of stripRepeatedLines(pages)) {
    for (const piece of chunkPage(text, options)) {
      const index = chunks.length;
      chunks.push({ id: `${documentId}#${index}`, documentId, documentName, page, index, text: piece });
    }
  }
  return chunks;
};
