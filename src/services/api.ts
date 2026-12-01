import type {
  AnswerRequest,
  EmbedKind,
  EmbedResponse,
  HealthResponse,
  HistoryTurn,
  RewriteResponse,
} from "../types";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const errorFrom = async (res: Response) => {
  let message = `Request failed (${res.status}).`;
  try {
    const body = (await res.json()) as { error?: string };
    if (body.error) message = body.error;
  } catch {
    /* not JSON */
  }
  return new ApiError(res.status, message);
};

export interface RetryInfo {
  attempt: number;
  waitMs: number;
}

/**
 * POST with retries on rate limits (429) and transient upstream errors (502/503),
 * using exponential backoff. The free Gemini tier has low per-minute limits,
 * so waiting a bit is usually all that is needed.
 */
const postWithRetry = async (
  url: string,
  body: unknown,
  { retries = 4, onRetry, signal }: { retries?: number; onRetry?: (info: RetryInfo) => void; signal?: AbortSignal } = {},
): Promise<Response> => {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (res.ok) return res;
    const retryable = res.status === 429 || res.status === 503;
    if (!retryable || attempt >= retries) throw await errorFrom(res);
    const waitMs = Math.min(60_000, 8_000 * 2 ** attempt);
    onRetry?.({ attempt: attempt + 1, waitMs });
    await sleep(waitMs);
  }
};

export const fetchHealth = async (): Promise<HealthResponse | null> => {
  try {
    const res = await fetch("/api/health");
    return res.ok ? ((await res.json()) as HealthResponse) : null;
  } catch {
    return null;
  }
};

export const EMBED_BATCH_SIZE = 50;

/** Embeds many texts in batches, reporting progress after each batch. */
export const embed = async (
  kind: EmbedKind,
  texts: string[],
  {
    titles,
    onProgress,
    onRetry,
    signal,
  }: {
    titles?: string[];
    onProgress?: (done: number, total: number) => void;
    onRetry?: (info: RetryInfo) => void;
    signal?: AbortSignal;
  } = {},
): Promise<{ model: string; vectors: number[][] }> => {
  const vectors: number[][] = [];
  let model = "";
  for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
    const res = await postWithRetry(
      "/api/embed",
      { kind, texts: texts.slice(i, i + EMBED_BATCH_SIZE), titles: titles?.slice(i, i + EMBED_BATCH_SIZE) },
      { onRetry, signal },
    );
    const data = (await res.json()) as EmbedResponse;
    model = data.model;
    vectors.push(...data.embeddings);
    onProgress?.(Math.min(i + EMBED_BATCH_SIZE, texts.length), texts.length);
  }
  return { model, vectors };
};

export const rewriteQuestion = async (
  question: string,
  history: HistoryTurn[],
  signal?: AbortSignal,
): Promise<RewriteResponse> => {
  const res = await postWithRetry("/api/rewrite", { question, history }, { retries: 2, signal });
  return (await res.json()) as RewriteResponse;
};

/** Streams the answer; calls onText with the full text so far. Returns the final text and model name. */
export const streamAnswer = async (
  request: AnswerRequest,
  onText: (text: string) => void,
  signal?: AbortSignal,
): Promise<{ text: string; model: string }> => {
  const res = await postWithRetry("/api/answer", request, { retries: 2, signal });
  const model = res.headers.get("X-Chat-Model") ?? "";
  if (!res.body) {
    const text = await res.text();
    onText(text);
    return { text, model };
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    onText(text);
  }
  text += decoder.decode();
  onText(text);
  return { text, model };
};
