/**
 * One interface for both embedding backends:
 *  - "browser": an open-source model running in a Web Worker (default, free, unlimited)
 *  - "gemini":  the Gemini API via /api/embed, paced to the free-tier quota
 */
import { DEFAULT_LOCAL_MODEL, localModelSpec, type DownloadProgress } from "../rag/localModels";
import type { EmbedKind, HealthResponse } from "../types";
import type { WorkerRequest, WorkerResponse } from "../workers/embedWorker";
import { embed as embedRemote } from "./api";

export interface EmbedProgress {
  done: number;
  total: number;
  /** Set while waiting for an API rate limit, in milliseconds. */
  waitingMs?: number;
  /** Set while the local model is being downloaded (first use only). */
  downloading?: DownloadProgress;
}

export interface EmbedOptions {
  titles?: string[];
  onProgress?: (p: EmbedProgress) => void;
  signal?: AbortSignal;
}

export interface Embedder {
  /** Stored with every chunk; a change triggers automatic re-indexing. */
  model: string;
  /** Short human-readable description for the UI. */
  label: string;
  local: boolean;
  embed(kind: EmbedKind, texts: string[], options?: EmbedOptions): Promise<number[][]>;
}

// ---------------------------------------------------------------------------
// Local (Web Worker) backend
// ---------------------------------------------------------------------------

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<number, { resolve: (v: number[][]) => void; reject: (e: Error) => void }>();
const downloadListeners = new Set<(p: DownloadProgress) => void>();
/** Requests run one after another; the model itself is single-threaded anyway. */
let queue: Promise<unknown> = Promise.resolve();

const getWorker = () => {
  if (worker) return worker;
  worker = new Worker(new URL("../workers/embedWorker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const msg = event.data;
    if (msg.type === "download") {
      downloadListeners.forEach((l) => l(msg));
      return;
    }
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    if (msg.type === "done") entry.resolve(msg.vectors);
    else entry.reject(new Error(`Embedding model error: ${msg.message}`));
  };
  return worker;
};

type WorkerCall = WorkerRequest extends infer R ? (R extends WorkerRequest ? Omit<R, "id"> : never) : never;

const callWorker = (request: WorkerCall): Promise<number[][]> => {
  const run = () =>
    new Promise<number[][]>((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      getWorker().postMessage({ ...request, id } as WorkerRequest);
    });
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
};

const LOCAL_BATCH = 16;

const localEmbedder = (modelId: string): Embedder => {
  const spec = localModelSpec(modelId);
  return {
    model: spec.id,
    label: `${spec.id.split("/")[1]} · on-device`,
    local: true,
    async embed(kind, texts, { onProgress, signal } = {}) {
      const onDownload = (p: DownloadProgress) => onProgress?.({ done: 0, total: texts.length, downloading: p });
      downloadListeners.add(onDownload);
      try {
        const out: number[][] = [];
        for (let i = 0; i < texts.length; i += LOCAL_BATCH) {
          if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
          out.push(...(await callWorker({ type: "embed", model: spec.id, texts: texts.slice(i, i + LOCAL_BATCH), kind })));
          onProgress?.({ done: Math.min(i + LOCAL_BATCH, texts.length), total: texts.length });
        }
        return out;
      } finally {
        downloadListeners.delete(onDownload);
      }
    },
  };
};

/** Starts downloading the model in the background, so the first question is fast. */
export const preloadLocalModel = (modelId: string) => {
  void callWorker({ type: "load", model: localModelSpec(modelId).id }).catch(() => undefined);
};

// ---------------------------------------------------------------------------
// Gemini API backend
// ---------------------------------------------------------------------------

const geminiEmbedder = (model: string): Embedder => ({
  model,
  label: `${model} · Gemini API`,
  local: false,
  async embed(kind, texts, { titles, onProgress, signal } = {}) {
    const { vectors } = await embedRemote(kind, texts, { titles, onProgress, signal });
    return vectors;
  },
});

/** Picks the backend the server is configured for (browser by default). */
export const createEmbedder = (health: HealthResponse | null): Embedder =>
  health?.embedProvider === "gemini"
    ? geminiEmbedder(health.embedModel)
    : localEmbedder(health?.embedModel ?? DEFAULT_LOCAL_MODEL);
