import type {
  AnswerRequest,
  EmbedKind,
  EmbedResponse,
  HealthResponse,
  HistoryTurn,
  RewriteResponse,
} from "../types";
import { RatePacer } from "./ratePacer";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly retryAfterSeconds?: number,
    public readonly daily = false,
  ) {
    super(message);
  }
}

/** Sleeps, but wakes up early (with an AbortError) if the signal is aborted. */
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });

const errorFrom = async (res: Response) => {
  let body: { error?: string; retryAfter?: number; daily?: boolean } = {};
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  const header = Number(res.headers.get("Retry-After"));
  const retryAfter = body.retryAfter ?? (Number.isFinite(header) && header > 0 ? header : undefined);
  return new ApiError(res.status, body.error ?? `Request failed (${res.status}).`, retryAfter, !!body.daily);
};

const post = (url: string, body: unknown, signal?: AbortSignal) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });

/**
 * POST with retries on rate limits (429) and transient errors (502/503).
 * Waits as long as the server says (Retry-After), else backs off exponentially.
 */
const postWithRetry = async (url: string, body: unknown, { retries = 3, signal }: { retries?: number; signal?: AbortSignal } = {}) => {
  for (let attempt = 0; ; attempt++) {
    const res = await post(url, body, signal);
    if (res.ok) return res;
    const err = await errorFrom(res);
    const retryable = (res.status === 429 && !err.daily) || res.status === 502 || res.status === 503;
    if (!retryable || attempt >= retries) throw err;
    await sleep(err.retryAfterSeconds ? err.retryAfterSeconds * 1000 + 500 : 4_000 * 2 ** attempt, signal);
  }
};

export const fetchHealth = async (): Promise<HealthResponse | null> => {
  try {
    const res = await fetch("/api/health");
    if (!res.ok) return null;
    const health = (await res.json()) as HealthResponse;
    configureEmbedRate(health.embedRequestsPerMinute);
    return health;
  } catch {
    return null;
  }
};

// ---------------------------------------------------------------------------
// Embeddings, paced to the provider's per-minute quota
// ---------------------------------------------------------------------------

export const EMBED_BATCH_SIZE = 20;

/** Shared by document and query embeddings, since they use the same quota. */
const embedPacer = new RatePacer(90);

/** Uses ~90% of the server's advertised limit, leaving headroom for other visitors' queries. */
export const configureEmbedRate = (requestsPerMinute: number | undefined) => {
  if (requestsPerMinute && requestsPerMinute > 0) embedPacer.perMinute = Math.max(5, Math.floor(requestsPerMinute * 0.9));
};

export const embedRatePerMinute = () => embedPacer.perMinute;

export interface EmbedProgress {
  done: number;
  total: number;
  /** Set while waiting for the rate limit, in milliseconds. */
  waitingMs?: number;
}

/** Embeds many texts in small batches without exceeding the per-minute quota. */
export const embed = async (
  kind: EmbedKind,
  texts: string[],
  {
    titles,
    onProgress,
    signal,
  }: { titles?: string[]; onProgress?: (p: EmbedProgress) => void; signal?: AbortSignal } = {},
): Promise<{ model: string; vectors: number[][] }> => {
  const vectors: number[][] = [];
  let model = "";

  for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
    const batch = texts.slice(i, i + EMBED_BATCH_SIZE);
    let failures = 0;

    for (;;) {
      const wait = embedPacer.waitTime(batch.length);
      if (wait > 0) {
        onProgress?.({ done: i, total: texts.length, waitingMs: wait });
        await sleep(Math.min(wait, 1_000), signal); // wake every second so the countdown stays live
        continue;
      }

      embedPacer.record(batch.length);
      const res = await post("/api/embed", { kind, texts: batch, titles: titles?.slice(i, i + EMBED_BATCH_SIZE) }, signal);
      if (res.ok) {
        const data = (await res.json()) as EmbedResponse;
        model = data.model;
        vectors.push(...data.embeddings);
        break;
      }

      const err = await errorFrom(res);
      const retryable = (res.status === 429 && !err.daily) || res.status === 502 || res.status === 503;
      if (!retryable || ++failures > 6) throw err;
      // Someone else (another tab, another visitor) used the quota: wait as long as the API says.
      embedPacer.block((err.retryAfterSeconds ?? 2 ** failures * 4) * 1000 + 1_000);
    }

    onProgress?.({ done: Math.min(i + EMBED_BATCH_SIZE, texts.length), total: texts.length });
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
