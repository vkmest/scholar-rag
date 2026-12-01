/** Loads PDFs in Node.js (used by tests and the evaluation CLI). */
import { readFile } from "node:fs/promises";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractPages } from "../../src/rag/pdfText";
import type { PageText } from "../../src/types";

export const readPdfFile = async (path: string): Promise<PageText[]> => {
  const data = new Uint8Array(await readFile(path));
  const loadingTask = getDocument({ data, verbosity: 0 });
  const pdf = await loadingTask.promise;
  try {
    return await extractPages(pdf);
  } finally {
    await loadingTask.destroy();
  }
};
