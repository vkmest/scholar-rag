/**
 * Open-source embedding models that run locally via transformers.js (ONNX):
 * in the visitor's browser (WebAssembly) or in Node.js (eval CLI).
 * No API key, no quota, and the document text never leaves the device.
 */
import type { EmbedKind } from "../types";

export interface LocalModelSpec {
  id: string;
  label: string;
  dims: number;
  /** Approximate download size of the quantized (q8) ONNX weights. */
  sizeMb: number;
  pooling: "cls" | "mean";
  /** Prefixes the model was trained with (asymmetric retrieval). */
  queryPrefix: string;
  docPrefix: string;
  languages: string;
}

export const LOCAL_MODELS: Record<string, LocalModelSpec> = {
  "Xenova/bge-small-en-v1.5": {
    id: "Xenova/bge-small-en-v1.5",
    label: "BGE small (English)",
    dims: 384,
    sizeMb: 34,
    pooling: "cls",
    queryPrefix: "Represent this sentence for searching relevant passages: ",
    docPrefix: "",
    languages: "English",
  },
  "Snowflake/snowflake-arctic-embed-xs": {
    id: "Snowflake/snowflake-arctic-embed-xs",
    label: "Arctic Embed XS (English)",
    dims: 384,
    sizeMb: 23,
    pooling: "cls",
    queryPrefix: "Represent this sentence for searching relevant passages: ",
    docPrefix: "",
    languages: "English",
  },
  "Xenova/multilingual-e5-small": {
    id: "Xenova/multilingual-e5-small",
    label: "E5 small (multilingual)",
    dims: 384,
    sizeMb: 118,
    pooling: "mean",
    queryPrefix: "query: ",
    docPrefix: "passage: ",
    languages: "100+ languages",
  },
};

export const DEFAULT_LOCAL_MODEL = "Xenova/bge-small-en-v1.5";

export const localModelSpec = (id: string): LocalModelSpec => LOCAL_MODELS[id] ?? LOCAL_MODELS[DEFAULT_LOCAL_MODEL]!;

export const withPrefix = (spec: LocalModelSpec, text: string, kind: EmbedKind) =>
  (kind === "query" ? spec.queryPrefix : spec.docPrefix) + text;

export interface DownloadProgress {
  /** 0..1 across all model files. */
  progress: number;
  loadedMb: number;
  totalMb: number;
}

type Extractor = (texts: string[], options: { pooling: "cls" | "mean"; normalize: boolean }) => Promise<{ tolist(): number[][] }>;

/**
 * Loads a model with transformers.js and returns an embed function.
 * `device` is "wasm" in browsers and "cpu" in Node.
 */
export const loadLocalEmbedder = async (
  modelId: string,
  { device, onDownload }: { device: "wasm" | "cpu" | "webgpu"; onDownload?: (p: DownloadProgress) => void },
) => {
  const spec = localModelSpec(modelId);
  const { pipeline, env } = await import("@huggingface/transformers");
  // In the browser, always fetch from the Hugging Face Hub (and cache it there).
  // Otherwise transformers.js first probes /models/... on our own server.
  if (device !== "cpu") env.allowLocalModels = false;

  // transformers.js reports progress per file; aggregate it into one number.
  const files = new Map<string, { loaded: number; total: number }>();
  const extractor = (await pipeline("feature-extraction", spec.id, {
    dtype: "q8",
    device,
    progress_callback: (event: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (event.status !== "progress" || !event.file || !event.total) return;
      files.set(event.file, { loaded: event.loaded ?? 0, total: event.total });
      let loaded = 0;
      let total = 0;
      for (const f of files.values()) {
        loaded += f.loaded;
        total += f.total;
      }
      onDownload?.({ progress: total ? loaded / total : 0, loadedMb: loaded / 1e6, totalMb: total / 1e6 });
    },
  })) as unknown as Extractor;

  return {
    spec,
    /** Returns L2-normalised vectors, one per text. */
    embed: async (texts: string[], kind: EmbedKind): Promise<number[][]> => {
      const output = await extractor(
        texts.map((t) => withPrefix(spec, t, kind)),
        { pooling: spec.pooling, normalize: true },
      );
      return output.tolist();
    },
  };
};
