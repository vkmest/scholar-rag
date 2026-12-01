// ---------------------------------------------------------------------------
// Domain types (shared by the browser app, the API functions and the eval CLI)
// ---------------------------------------------------------------------------

export type DocumentStatus = "processing" | "ready" | "error";

export interface DocumentMeta {
  id: string;
  name: string;
  pageCount: number;
  chunkCount: number;
  sizeBytes: number;
  addedAt: number;
  status: DocumentStatus;
  /** Progress message while processing, error message on failure. */
  statusText?: string;
  /** Processing progress from 0 to 1. */
  progress?: number;
  /** Whether the document is included in searches (default: true). */
  enabled?: boolean;
  /** Version of the ingestion pipeline that indexed this document. */
  indexVersion?: number;
}

/** Plain text of a single PDF page. */
export interface PageText {
  page: number;
  text: string;
}

export interface Chunk {
  id: string;
  documentId: string;
  documentName: string;
  page: number;
  /** Position of the chunk inside its document (0-based). */
  index: number;
  text: string;
}

export interface EmbeddedChunk extends Chunk {
  /** L2-normalised embedding vector. */
  embedding: Float32Array;
  embeddingModel: string;
}

/** A retrieved passage that is shown to the LLM and to the user. */
export interface Source {
  /** 1-based number used for citations like [1]. */
  n: number;
  chunkId: string;
  documentId: string;
  documentName: string;
  page: number;
  text: string;
  score: number;
}

export type Role = "user" | "assistant";

export interface HistoryTurn {
  role: Role;
  content: string;
}

export interface ChatMessage {
  id: string;
  role: Role;
  content: string;
  createdAt: number;
  status?: "thinking" | "streaming" | "done" | "error";
  /** Pipeline stage while the assistant is still working. */
  stage?: "rewriting" | "searching" | "answering";
  sources?: Source[];
  /** Debug info shown under an answer ("how did we search?"). */
  trace?: {
    standaloneQuestion?: string;
    searchQueries?: string[];
    model?: string;
    retrievalMs?: number;
    totalMs?: number;
  };
}

// ---------------------------------------------------------------------------
// API contracts (browser <-> /api/*)
// ---------------------------------------------------------------------------

export type EmbedKind = "document" | "query";

export interface EmbedRequest {
  kind: EmbedKind;
  texts: string[];
  /** Optional per-text titles for documents (improves document embeddings). */
  titles?: string[];
}

export interface EmbedResponse {
  model: string;
  dims: number;
  embeddings: number[][];
}

export interface RewriteRequest {
  question: string;
  history: HistoryTurn[];
}

export interface RewriteResponse {
  standaloneQuestion: string;
  searchQueries: string[];
}

export interface AnswerSource {
  n: number;
  documentName: string;
  page: number;
  text: string;
}

export interface AnswerRequest {
  question: string;
  history: HistoryTurn[];
  sources: AnswerSource[];
}

export interface HealthResponse {
  ok: boolean;
  /** "browser": embeddings run on the visitor's device; "gemini": via the Gemini API. */
  embedProvider: "browser" | "gemini";
  embedModel: string;
  embedDims: number;
  chatProvider: string;
  chatModel: string;
  hasGeminiKey: boolean;
  hasDeepseekKey: boolean;
  /** How many texts per minute the embedding API accepts (Gemini free tier: 100). */
  embedRequestsPerMinute: number;
}
