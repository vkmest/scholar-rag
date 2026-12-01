import type { PageText } from "../types";

/** Minimal structural types for the parts of pdf.js we use (works with both the browser and Node builds). */
interface PdfTextItem {
  str?: string;
  hasEOL?: boolean;
}
interface PdfPage {
  getTextContent(): Promise<{ items: unknown[] }>;
  cleanup?(): void;
}
export interface PdfDocumentLike {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
}

/**
 * Extracts plain text per page. Line breaks reported by pdf.js are kept, so
 * the chunker can re-join words that were hyphenated across lines.
 */
export const extractPages = async (
  pdf: PdfDocumentLike,
  onProgress?: (page: number, total: number) => void,
): Promise<PageText[]> => {
  const pages: PageText[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    let text = "";
    for (const raw of content.items) {
      const item = raw as PdfTextItem;
      if (typeof item.str !== "string") continue;
      text += item.str;
      text += item.hasEOL ? "\n" : item.str && !item.str.endsWith(" ") ? " " : "";
    }
    pages.push({ page: n, text });
    page.cleanup?.();
    onProgress?.(n, pdf.numPages);
  }
  return pages;
};
