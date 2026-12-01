import { extractPages } from "../rag/pdfText";
import type { PageText } from "../types";

/** pdf.js is large, so it is loaded lazily the first time a PDF is opened. */
const loadPdfJs = async () => {
  const [pdfjs, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
};

const open = async (data: ArrayBuffer) => {
  const pdfjs = await loadPdfJs();
  // pdf.js transfers (detaches) the buffer it is given, so pass a copy.
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) });
  return { pdf: await loadingTask.promise, close: () => loadingTask.destroy() };
};

export const readPdfPages = async (
  data: ArrayBuffer,
  onProgress?: (page: number, total: number) => void,
): Promise<PageText[]> => {
  const { pdf, close } = await open(data);
  try {
    return await extractPages(pdf, onProgress);
  } finally {
    await close();
  }
};

/**
 * Renders one page of a stored PDF into a NEW canvas, scaled to the given CSS width.
 * (pdf.js refuses concurrent renders into the same canvas, so each call gets its own.)
 */
export const renderPdfPage = async (blob: Blob, pageNumber: number, cssWidth: number): Promise<HTMLCanvasElement> => {
  const canvas = document.createElement("canvas");
  const { pdf, close } = await open(await blob.arrayBuffer());
  try {
    const page = await pdf.getPage(pageNumber);
    const unscaled = page.getViewport({ scale: 1 });
    const dpr = window.devicePixelRatio || 1;
    const viewport = page.getViewport({ scale: (cssWidth / unscaled.width) * dpr });
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
    await page.render({ canvas, viewport }).promise;
    return canvas;
  } finally {
    await close();
  }
};
