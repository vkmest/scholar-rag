/// <reference lib="webworker" />
/**
 * Runs the embedding model off the main thread, so the UI stays responsive
 * while hundreds of chunks are embedded. The model is downloaded once from
 * the Hugging Face Hub and cached by the browser.
 */
import { loadLocalEmbedder } from "../rag/localModels";
import type { EmbedKind } from "../types";

export type WorkerRequest =
  | { id: number; type: "load"; model: string }
  | { id: number; type: "embed"; model: string; texts: string[]; kind: EmbedKind };

export type WorkerResponse =
  | { id: number; type: "done"; vectors: number[][] }
  | { id: number; type: "error"; message: string }
  | { type: "download"; model: string; progress: number; loadedMb: number; totalMb: number };

declare const self: DedicatedWorkerGlobalScope;

let current: { model: string; ready: ReturnType<typeof loadLocalEmbedder> } | null = null;

/** Loads the model, retrying a few times: a 35 MB download can fail on a flaky connection. */
const loadWithRetry = async (model: string, attempts = 3): Promise<Awaited<ReturnType<typeof loadLocalEmbedder>>> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await loadLocalEmbedder(model, {
        device: "wasm",
        onDownload: (p) => self.postMessage({ type: "download", model, ...p } satisfies WorkerResponse),
      });
    } catch (err) {
      if (attempt >= attempts) throw err;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
};

const load = (model: string) => {
  if (current?.model !== model) current = { model, ready: loadWithRetry(model) };
  return current.ready;
};

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    const embedder = await load(req.model);
    const vectors = req.type === "embed" ? await embedder.embed(req.texts, req.kind) : [];
    self.postMessage({ id: req.id, type: "done", vectors } satisfies WorkerResponse);
  } catch (err) {
    if (current?.model === req.model) current = null; // allow a retry after a failed download
    self.postMessage({ id: req.id, type: "error", message: (err as Error).message } satisfies WorkerResponse);
  }
};
