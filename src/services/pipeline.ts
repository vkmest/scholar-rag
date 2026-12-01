/**
 * The RAG pipeline as seen from the browser:
 *
 *   ingest:  PDF -> pages -> header/footer cleanup -> sentence-aware chunks -> embeddings -> IndexedDB
 *   ask:     question (+ chat history) -> query rewrite -> query embeddings
 *            -> hybrid retrieval (vector + BM25, fused with RRF) -> streamed, cited answer
 */
import { chunkDocument } from "../rag/chunker";
import { l2normalize, retrieve, type RetrievalResult } from "../rag/retrieval";
import type { ChatMessage, DocumentMeta, EmbeddedChunk, HistoryTurn } from "../types";
import { embed, embedRatePerMinute, rewriteQuestion, streamAnswer } from "./api";
import { readPdfPages } from "./pdf";

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** Bump when chunking/cleanup changes, so stored documents are re-indexed automatically. */
export const INDEX_VERSION = 2;

const titleOf = (fileName: string) => fileName.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ");

/** Turns a PDF into embedded chunks. Throws with a user-friendly message on failure. */
export const ingestPdf = async (
  doc: Pick<DocumentMeta, "id" | "name">,
  data: ArrayBuffer,
  onStatus: (text: string, progress: number) => void,
): Promise<{ pageCount: number; chunks: EmbeddedChunk[] }> => {
  onStatus("Reading PDF…", 0.02);
  let pages;
  try {
    // Reading pages is roughly the first 20% of the work, embedding the rest.
    pages = await readPdfPages(data, (p, total) => onStatus(`Reading page ${p} of ${total}…`, 0.2 * (p / total)));
  } catch {
    throw new Error("Could not read this PDF (is it password-protected or corrupted?).");
  }

  const chunks = chunkDocument(doc.id, doc.name, pages);
  if (!chunks.length) {
    throw new Error("No selectable text found. Scanned PDFs need OCR first.");
  }

  const { model, vectors } = await embed(
    "document",
    chunks.map((c) => c.text),
    {
      titles: chunks.map(() => titleOf(doc.name)),
      onProgress: ({ done, total, waitingMs }) => {
        const progress = 0.2 + 0.8 * (done / total);
        if (waitingMs) {
          onStatus(`${done} of ${total} chunks · free-tier pause, resuming in ${Math.ceil(waitingMs / 1000)}s`, progress);
          return;
        }
        // Time left is bounded by the per-minute embedding quota.
        const minutesLeft = (total - done) / embedRatePerMinute();
        const eta = minutesLeft > 1 ? ` · about ${Math.ceil(minutesLeft)} min left` : "";
        onStatus(`Embedding ${done} of ${total} chunks${eta}`, progress);
      },
    },
  );

  return {
    pageCount: pages.length,
    chunks: chunks.map((c, i) => ({ ...c, embedding: l2normalize(vectors[i]!), embeddingModel: model })),
  };
};

/** Turns previous chat messages into compact history for the LLM. */
export const toHistory = (messages: ChatMessage[], maxTurns = 6): HistoryTurn[] =>
  messages
    .filter((m) => m.status === "done" && m.content.trim())
    .slice(-maxTurns)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }));

export interface AskCallbacks {
  onStage: (stage: "rewriting" | "searching" | "answering") => void;
  onRetrieved: (result: RetrievalResult, info: { standaloneQuestion: string; searchQueries: string[] }) => void;
  onText: (text: string) => void;
  signal?: AbortSignal;
}

export const askQuestion = async (
  question: string,
  history: HistoryTurn[],
  chunks: EmbeddedChunk[],
  { onStage, onRetrieved, onText, signal }: AskCallbacks,
) => {
  const started = performance.now();

  onStage("rewriting");
  const { standaloneQuestion, searchQueries } = await rewriteQuestion(question, history, signal);

  onStage("searching");
  const { vectors } = await embed("query", searchQueries, { signal });
  const retrieval = retrieve(searchQueries, vectors.map(l2normalize), chunks);
  const retrievalMs = performance.now() - started;
  onRetrieved(retrieval, { standaloneQuestion, searchQueries });

  if (!retrieval.sources.length) {
    const text = "I couldn't find anything related to that in your documents. Try rephrasing the question.";
    onText(text);
    return { text, model: "", retrievalMs, totalMs: performance.now() - started, ...retrieval };
  }

  onStage("answering");
  const { text, model } = await streamAnswer(
    {
      question: standaloneQuestion,
      history,
      sources: retrieval.sources.map(({ n, documentName, page, text: t }) => ({ n, documentName, page, text: t })),
    },
    onText,
    signal,
  );

  return { text, model, retrievalMs, totalMs: performance.now() - started, ...retrieval };
};
