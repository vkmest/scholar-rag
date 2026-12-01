/**
 * Request handlers behind /api/*. They use the standard Web Request/Response
 * API and are served by the Vite server in both `npm run dev` and `npm start`
 * (see local-api.ts). The eval CLI calls the core functions directly.
 */
import type {
  AnswerRequest,
  AnswerSource,
  EmbedRequest,
  EmbedResponse,
  HealthResponse,
  HistoryTurn,
  RewriteRequest,
  RewriteResponse,
} from "../src/types.js";
import { config } from "./config.js";
import { embedTexts } from "./gemini.js";
import {
  HttpError,
  enforceRateLimit,
  errorResponse,
  json,
  readJson,
  requireArray,
  requireString,
} from "./http.js";
import { completeJson, streamChat } from "./llm.js";
import { ANSWER_SYSTEM, REWRITE_SYSTEM, answerUserPrompt, rewriteUserPrompt } from "./prompts.js";

const MAX_HISTORY_TURNS = 6;
const MAX_TURN_CHARS = 2_000;

const sanitizeHistory = (value: unknown): HistoryTurn[] =>
  (Array.isArray(value) ? value : [])
    .filter(
      (t): t is HistoryTurn =>
        !!t && (t.role === "user" || t.role === "assistant") && typeof t.content === "string" && !!t.content.trim(),
    )
    .slice(-MAX_HISTORY_TURNS)
    .map((t) => ({ role: t.role, content: t.content.slice(0, MAX_TURN_CHARS) }));

// ---------------------------------------------------------------------------
// Core logic (also used directly by the evaluation CLI)
// ---------------------------------------------------------------------------

export const rewriteQuery = async (question: string, history: HistoryTurn[]): Promise<RewriteResponse> => {
  try {
    const ask = () =>
      completeJson<Partial<RewriteResponse>>({ system: REWRITE_SYSTEM, user: rewriteUserPrompt(question, history) });
    // One retry: models occasionally emit malformed JSON.
    const parsed = await ask().catch(ask);
    const standaloneQuestion =
      typeof parsed.standaloneQuestion === "string" && parsed.standaloneQuestion.trim()
        ? parsed.standaloneQuestion.trim()
        : question;
    const queries = (Array.isArray(parsed.searchQueries) ? parsed.searchQueries : [])
      .filter((q): q is string => typeof q === "string" && !!q.trim())
      .map((q) => q.trim().slice(0, 300));
    const searchQueries = [...new Set([standaloneQuestion, ...queries])].slice(0, 4);
    return { standaloneQuestion, searchQueries };
  } catch (err) {
    // Rewriting is an optimisation: fall back to the raw question on any failure.
    console.warn("[rewrite] falling back to raw question:", (err as Error).message);
    return { standaloneQuestion: question, searchQueries: [question] };
  }
};

export const answerStream = (question: string, history: HistoryTurn[], sources: AnswerSource[]) =>
  streamChat({
    system: ANSWER_SYSTEM,
    history,
    user: answerUserPrompt(question, sources),
  });

// ---------------------------------------------------------------------------
// HTTP handlers
// ---------------------------------------------------------------------------

export const handleEmbed = async (request: Request) => {
  try {
    const body = await readJson<EmbedRequest>(request, 3_000_000);
    if (body.kind !== "document" && body.kind !== "query") throw new HttpError(400, '"kind" must be "document" or "query".');
    const texts = requireArray(body.texts, "texts", 100).map((t, i) => requireString(t, `texts[${i}]`, 8_000));
    const titles = Array.isArray(body.titles) ? body.titles.map((t) => String(t).slice(0, 200)) : undefined;

    enforceRateLimit(request);
    const embeddings = await embedTexts(texts, body.kind, titles);
    const res: EmbedResponse = { model: config.embedModel, dims: config.embedDims, embeddings };
    return json(res);
  } catch (err) {
    return errorResponse(err);
  }
};

export const handleRewrite = async (request: Request) => {
  try {
    const body = await readJson<RewriteRequest>(request, 50_000);
    const question = requireString(body.question, "question", 2_000);
    enforceRateLimit(request);
    return json(await rewriteQuery(question, sanitizeHistory(body.history)));
  } catch (err) {
    return errorResponse(err);
  }
};

export const handleAnswer = async (request: Request) => {
  try {
    const body = await readJson<AnswerRequest>(request, 200_000);
    const question = requireString(body.question, "question", 2_000);
    const sources = requireArray<AnswerSource>(body.sources, "sources", 12).map((s, i) => ({
      n: Number(s.n) || i + 1,
      documentName: String(s.documentName ?? "document").slice(0, 200),
      page: Number(s.page) || 0,
      text: requireString(s.text, `sources[${i}].text`, 6_000),
    }));
    if (!sources.length) throw new HttpError(400, "At least one source is required.");
    enforceRateLimit(request);

    const iterator = answerStream(question, sanitizeHistory(body.history), sources);
    // Pull the first token before responding, so upstream errors (bad key,
    // rate limit) still produce a proper HTTP status instead of a broken stream.
    const first = await iterator.next();
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          if (!first.done) controller.enqueue(encoder.encode(first.value));
          for await (const delta of iterator) controller.enqueue(encoder.encode(delta));
        } catch (err) {
          console.error("[answer] stream interrupted", err);
          controller.enqueue(encoder.encode("\n\n_(The answer was interrupted by an error. Please try again.)_"));
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Chat-Model": config.chatModel,
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
};

export const handleHealth = async () => {
  const browser = config.embedProvider === "browser";
  const chatKey = config.chatProvider === "deepseek" ? !!config.deepseekApiKey : !!config.geminiApiKey;
  const res: HealthResponse = {
    ok: chatKey && (browser || !!config.geminiApiKey),
    embedProvider: config.embedProvider,
    embedModel: browser ? config.localEmbedModel : config.embedModel,
    embedDims: browser ? 384 : config.embedDims,
    chatProvider: config.chatProvider,
    chatModel: config.chatModel,
    hasGeminiKey: !!config.geminiApiKey,
    hasDeepseekKey: !!config.deepseekApiKey,
    embedRequestsPerMinute: config.embedRequestsPerMinute,
  };
  return json(res);
};
