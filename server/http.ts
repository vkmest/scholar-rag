import { config } from "./config.js";

/** An error that maps directly onto an HTTP status code. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

/** Turns any thrown value into a JSON error response with a sensible status. */
export const errorResponse = (err: unknown) => {
  if (err instanceof HttpError) return json({ error: err.message }, err.status);

  const status = upstreamStatus(err);
  if (status === 429) {
    return json({ error: "The AI provider's rate limit was reached. Please wait a minute and try again." }, 429);
  }
  if (status === 401 || status === 403) {
    console.error("[api] upstream auth error", err);
    return json({ error: "The server's AI API key is missing or invalid." }, 502);
  }
  console.error("[api] unexpected error", err);
  return json({ error: "Something went wrong while talking to the AI provider." }, 502);
};

/** Best-effort extraction of an HTTP status from SDK errors (Gemini + OpenAI SDKs). */
export const upstreamStatus = (err: unknown): number | undefined => {
  if (typeof err !== "object" || err === null) return undefined;
  const e = err as { status?: unknown; code?: unknown; message?: unknown };
  if (typeof e.status === "number") return e.status;
  if (typeof e.code === "number") return e.code;
  const match = typeof e.message === "string" ? e.message.match(/\b(4\d\d|5\d\d)\b/) : null;
  return match ? Number(match[1]) : undefined;
};

export const readJson = async <T>(request: Request, maxBytes = 2_000_000): Promise<T> => {
  if (request.method !== "POST") throw new HttpError(405, "Use POST.");
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, "Request body too large.");
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, "Invalid JSON body.");
  }
};

// ---------------------------------------------------------------------------
// Rate limiting (best effort). Each serverless instance keeps its own window,
// which is enough to stop a single client from burning the demo's API quota.
// For stronger guarantees, add a Vercel Firewall rate-limit rule as well.
// ---------------------------------------------------------------------------

const hits = new Map<string, number[]>();

export const clientIp = (request: Request) =>
  request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";

export const enforceRateLimit = (request: Request, cost = 1) => {
  const limit = config.rateLimitPerMinute;
  if (!limit || limit <= 0) return;

  const now = Date.now();
  const ip = clientIp(request);
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (recent.length + cost > limit) {
    throw new HttpError(429, "Too many requests from your connection. Please wait a minute.");
  }
  for (let i = 0; i < cost; i++) recent.push(now);
  hits.set(ip, recent);

  if (hits.size > 5_000) hits.clear(); // keep memory bounded
};

// ---------------------------------------------------------------------------
// Small validation helpers
// ---------------------------------------------------------------------------

export const requireString = (value: unknown, name: string, maxLength: number): string => {
  if (typeof value !== "string" || !value.trim()) throw new HttpError(400, `"${name}" must be a non-empty string.`);
  if (value.length > maxLength) throw new HttpError(413, `"${name}" is too long (max ${maxLength} characters).`);
  return value;
};

export const requireArray = <T = unknown>(value: unknown, name: string, maxItems: number): T[] => {
  if (!Array.isArray(value)) throw new HttpError(400, `"${name}" must be an array.`);
  if (value.length > maxItems) throw new HttpError(413, `"${name}" has too many items (max ${maxItems}).`);
  return value as T[];
};
