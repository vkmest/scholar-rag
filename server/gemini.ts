import { GoogleGenAI } from "@google/genai";
import type { EmbedKind } from "../src/types.js";
import { config } from "./config.js";
import { HttpError } from "./http.js";

let client: GoogleGenAI | null = null;

export const gemini = () => {
  const apiKey = config.geminiApiKey;
  if (!apiKey) throw new HttpError(500, "GEMINI_API_KEY is not configured on the server.");
  client ??= new GoogleGenAI({ apiKey });
  return client;
};

/**
 * gemini-embedding-2 has no `taskType` parameter. Instead, the task is written
 * into the text itself, using an asymmetric format for queries vs. documents.
 * The older gemini-embedding-001 uses `taskType` instead, which we still
 * support so the model can be swapped with one env var.
 */
const usesPromptTasks = (model: string) => !model.includes("embedding-001");

export const formatForEmbedding = (text: string, kind: EmbedKind, title?: string, model = config.embedModel) => {
  if (!usesPromptTasks(model)) return text;
  return kind === "query"
    ? `task: question answering | query: ${text}`
    : `title: ${title?.trim() || "none"} | text: ${text}`;
};

const normalize = (v: number[]) => {
  let norm = 0;
  for (const x of v) norm += x * x;
  norm = Math.sqrt(norm) || 1;
  return v.map((x) => x / norm);
};

const EMBED_BATCH = 50;

/** Embeds texts, preserving order. Each text becomes its own vector. */
export const embedTexts = async (texts: string[], kind: EmbedKind, titles?: string[]): Promise<number[][]> => {
  const model = config.embedModel;
  const dims = config.embedDims;
  const promptTasks = usesPromptTasks(model);
  const out: number[][] = [];

  for (let start = 0; start < texts.length; start += EMBED_BATCH) {
    const batch = texts.slice(start, start + EMBED_BATCH).map((t, i) =>
      formatForEmbedding(t, kind, titles?.[start + i], model),
    );

    const embedBatch = async (items: string[]) => {
      const res = await gemini().models.embedContent({
        model,
        // gemini-embedding-2 aggregates plain multi-part input into ONE vector,
        // so every text is wrapped in its own Content object.
        contents: items.map((text) => ({ role: "user", parts: [{ text }] })),
        config: {
          outputDimensionality: dims,
          ...(promptTasks ? {} : { taskType: kind === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT" }),
        },
      });
      return (res.embeddings ?? []).map((e) => e.values ?? []);
    };

    let vectors = await embedBatch(batch);
    if (vectors.length !== batch.length) {
      // Defensive fallback: embed one by one if the API merged the batch.
      vectors = [];
      for (const item of batch) vectors.push(...(await embedBatch([item])));
    }
    out.push(...vectors.map(normalize));
  }

  return out;
};
