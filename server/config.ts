/**
 * Server-side configuration. Everything here is read from environment variables
 * (`.env.local`, loaded by the Vite server) and is
 * never sent to the browser.
 */

export type Provider = "gemini" | "deepseek";
export type EmbedProvider = "browser" | "gemini";

const env = (name: string): string | undefined => {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
};

export const config = {
  get geminiApiKey() {
    return env("GEMINI_API_KEY") ?? env("GOOGLE_API_KEY");
  },
  get deepseekApiKey() {
    return env("DEEPSEEK_API_KEY");
  },
  /**
   * Where document embeddings are computed: "browser" (default) runs a small
   * open-source model on the visitor's device; "gemini" uses the Gemini API.
   */
  get embedProvider(): EmbedProvider {
    return env("EMBEDDING_PROVIDER")?.toLowerCase() === "gemini" ? "gemini" : "browser";
  },
  get localEmbedModel() {
    return env("LOCAL_EMBED_MODEL") ?? "Xenova/bge-small-en-v1.5";
  },
  get embedModel() {
    return env("GEMINI_EMBED_MODEL") ?? "gemini-embedding-2";
  },
  get embedDims() {
    return Number(env("GEMINI_EMBED_DIMS") ?? 768);
  },
  get geminiChatModel() {
    return env("GEMINI_CHAT_MODEL") ?? "gemini-3.5-flash-lite";
  },
  get deepseekModel() {
    return env("DEEPSEEK_MODEL") ?? "deepseek-flash";
  },
  /** Let DeepSeek reason before answering (slower, more tokens). Off by default. */
  get deepseekThinking() {
    return env("DEEPSEEK_THINKING")?.toLowerCase() === "true";
  },
  get deepseekBaseUrl() {
    return env("DEEPSEEK_BASE_URL") ?? "https://api.deepseek.com";
  },
  /**
   * Gemini counts every embedded text as one request. The free tier allows 100
   * per minute per project; raise this if your project has billing enabled.
   */
  get embedRequestsPerMinute() {
    return Number(env("GEMINI_EMBED_RPM") ?? 100);
  },
  get rateLimitPerMinute() {
    return Number(env("RATE_LIMIT_PER_MINUTE") ?? 40);
  },
  /** Which provider generates answers and rewrites queries. */
  get chatProvider(): Provider {
    const wanted = (env("LLM_PROVIDER") ?? "auto").toLowerCase();
    if (wanted === "gemini") return "gemini";
    if (wanted === "deepseek") return "deepseek";
    return this.deepseekApiKey ? "deepseek" : "gemini";
  },
  get chatModel() {
    return this.chatProvider === "deepseek" ? this.deepseekModel : this.geminiChatModel;
  },
};
