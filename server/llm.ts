import OpenAI from "openai";
import type { HistoryTurn } from "../src/types.js";
import { config } from "./config.js";
import { gemini } from "./gemini.js";
import { HttpError } from "./http.js";

/**
 * Provider-agnostic chat interface. Answers can come from Gemini (free tier)
 * or DeepSeek (OpenAI-compatible API); the rest of the app does not care.
 */
export interface ChatRequest {
  system: string;
  history?: HistoryTurn[];
  user: string;
  temperature?: number;
  maxTokens?: number;
}

let deepseekClient: OpenAI | null = null;

const deepseek = () => {
  const apiKey = config.deepseekApiKey;
  if (!apiKey) throw new HttpError(500, "DEEPSEEK_API_KEY is not configured on the server.");
  deepseekClient ??= new OpenAI({ apiKey, baseURL: config.deepseekBaseUrl });
  return deepseekClient;
};

const toGeminiContents = (req: ChatRequest) => [
  ...(req.history ?? []).map((t) => ({
    role: t.role === "assistant" ? "model" : "user",
    parts: [{ text: t.content }],
  })),
  { role: "user", parts: [{ text: req.user }] },
];

const toOpenAiMessages = (req: ChatRequest): OpenAI.Chat.ChatCompletionMessageParam[] => [
  { role: "system", content: req.system },
  ...(req.history ?? []).map((t) => ({ role: t.role, content: t.content }) as const),
  { role: "user", content: req.user },
];

/**
 * DeepSeek's current models "think" before answering by default, and that hidden
 * reasoning counts against max_tokens: a hard question could use the whole budget
 * on reasoning and return an empty or cut-off answer. For grounded RAG answers the
 * reasoning adds latency and cost without helping, so it is off unless
 * DEEPSEEK_THINKING=true. (The SDK forwards this extra body field as-is.)
 */
const deepseekThinking = () =>
  config.deepseekThinking ? {} : ({ thinking: { type: "disabled" } } as Record<string, unknown>);

const LENGTH_NOTICE = "\n\n_(The answer reached the length limit and was cut off. Try a narrower question.)_";

/** Streams the model's answer as plain text deltas. */
export async function* streamChat(req: ChatRequest): AsyncGenerator<string> {
  if (config.chatProvider === "deepseek") {
    const stream = await deepseek().chat.completions.create({
      model: config.deepseekModel,
      messages: toOpenAiMessages(req),
      temperature: req.temperature ?? 0.2,
      max_tokens: req.maxTokens ?? (config.deepseekThinking ? 6000 : 2000),
      stream: true,
      ...deepseekThinking(),
    });
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) yield delta;
      if (chunk.choices[0]?.finish_reason === "length") yield LENGTH_NOTICE;
    }
    return;
  }

  const stream = await gemini().models.generateContentStream({
    model: config.geminiChatModel,
    contents: toGeminiContents(req),
    config: {
      systemInstruction: req.system,
      temperature: req.temperature ?? 0.2,
      maxOutputTokens: req.maxTokens ?? 2000,
    },
  });
  for await (const chunk of stream) {
    const text = chunk.text;
    if (text) yield text;
    if (chunk.candidates?.[0]?.finishReason === "MAX_TOKENS") yield LENGTH_NOTICE;
  }
}

/** Asks the model for a JSON object and parses it. */
export const completeJson = async <T>(req: ChatRequest): Promise<T> => {
  let raw: string;

  if (config.chatProvider === "deepseek") {
    const res = await deepseek().chat.completions.create({
      model: config.deepseekModel,
      messages: toOpenAiMessages(req),
      temperature: req.temperature ?? 0,
      max_tokens: req.maxTokens ?? 800,
      response_format: { type: "json_object" },
      ...deepseekThinking(),
    });
    raw = res.choices[0]?.message?.content ?? "";
  } else {
    const res = await gemini().models.generateContent({
      model: config.geminiChatModel,
      contents: toGeminiContents(req),
      config: {
        systemInstruction: req.system,
        temperature: req.temperature ?? 0,
        maxOutputTokens: req.maxTokens ?? 800,
        responseMimeType: "application/json",
      },
    });
    raw = res.text ?? "";
  }

  return parseJsonLoose<T>(raw);
};

/** Parses model output as JSON, tolerating code fences and text around the object. */
export const parseJsonLoose = <T>(raw: string): T => {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1)) as T;
    throw new Error(`Model did not return valid JSON: ${cleaned.slice(0, 120)}`);
  }
};
