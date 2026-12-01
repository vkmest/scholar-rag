/**
 * The RAG pipeline as seen from the browser:
 *
 *   ingest:  PDF -> pages -> sentence-aware chunks -> embeddings -> IndexedDB
 *   ask:     question (+ chat history) -> query rewrite -> query embeddings
 *            -> hybrid retrieval (vector + BM25, fused with RRF) -> streamed, cited answer
 */
import { chunkDocument } from "../rag/chunker";
import { l2normalize, retrieve, type RetrievalResult } from "../rag/retrieval";
import type { ChatMessage, DocumentMeta, EmbeddedChunk, HistoryTurn } from "../types";
import { embed, rewriteQuestion, streamAnswer, type RetryInfo } from "./api";
import { readPdfPages } from "./pdf";

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

const titleOf = (fileName: string) => fileName.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ");

export interface IngestCallbacks {
  onStatus: (text: string) => void;
}

/** Turns a PDF into embedded chunks. Throws with a user-friendly message on failure. */
export const ingestPdf = async (
  doc: Pick<DocumentMeta, "id" | "name">,
  data: ArrayBuffer,
  { onStatus }: IngestCallbacks,
): Promise<{ pageCount: number; chunks: EmbeddedChunk[] }> => {
  onStatus("Reading PDF…");
  let pages;
  try {
    pages = await readPdfPages(data, (p, total) => onStatus(`Reading page ${p}/${total}…`));
  } catch {
    throw new Error("Could not read this PDF (is it password-protected or corrupted?).");
  }

  const chunks = chunkDocument(doc.id, doc.name, pages);
  if (!chunks.length) {
    throw new Error("No selectable text found. Scanned PDFs need OCR before they can be used.");
  }

  const onRetry = ({ waitMs }: RetryInfo) => onStatus(`Rate limited, retrying in ${Math.round(waitMs / 1000)}s…`);
  const { model, vectors } = await embed(
    "document",
    chunks.map((c) => c.text),
    {
      titles: chunks.map(() => titleOf(doc.name)),
      onProgress: (done, total) => onStatus(`Embedding ${done}/${total} chunks…`),
      onRetry,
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
    .filter((m) => m.status !== "error" && m.content.trim() && !m.id.startsWith("system-"))
    .slice(-maxTurns)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }));

export interface AskCallbacks {
  onStage: (stage: "rewriting" | "searching" | "answering") => void;
  onRetrieved: (result: RetrievalResult, info: { standaloneQuestion: string; searchQueries: string[] }) => void;
  onText: (text: string) => void;
}

export const askQuestion = async (
  question: string,
  history: HistoryTurn[],
  chunks: EmbeddedChunk[],
  { onStage, onRetrieved, onText }: AskCallbacks,
) => {
  const started = performance.now();

  onStage("rewriting");
  const { standaloneQuestion, searchQueries } = await rewriteQuestion(question, history);

  onStage("searching");
  const { vectors } = await embed("query", searchQueries);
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
  );

  return { text, model, retrievalMs, totalMs: performance.now() - started, ...retrieval };
};
