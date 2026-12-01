/**
 * Smoke-tests your configuration (keys, model names, embedding backend) before you run the app.
 *
 *   npm run check:api
 */
import { config } from "../server/config";
import { embedTexts } from "../server/gemini";
import { completeJson, streamChat } from "../server/llm";
import { loadLocalEmbedder } from "../src/rag/localModels";
import { dot } from "../src/rag/retrieval";

const ok = (msg: string) => console.log(`  \x1b[32m✔\x1b[0m ${msg}`);
const fail = (msg: string) => console.log(`  \x1b[31m✘\x1b[0m ${msg}`);
let failures = 0;

const step = async (name: string, fn: () => Promise<string>) => {
  try {
    ok(`${name}: ${await fn()}`);
  } catch (err) {
    failures++;
    fail(`${name}: ${(err as Error).message.split("\n")[0]}`);
  }
};

const browser = config.embedProvider === "browser";
const chatKeyName = config.chatProvider === "deepseek" ? "DEEPSEEK_API_KEY" : "GEMINI_API_KEY";
const geminiNeeded = !browser || config.chatProvider === "gemini";

console.log("\nConfiguration");
console.log(
  `  Embeddings        ${browser ? `${config.localEmbedModel} (runs in the browser, no key needed)` : `${config.embedModel} (Gemini API)`}`,
);
console.log(`  Answers           ${config.chatProvider} / ${config.chatModel} (uses ${chatKeyName})`);
console.log(`  GEMINI_API_KEY    ${config.geminiApiKey ? "set" : geminiNeeded ? "MISSING (required)" : "not set (not needed)"}`);
console.log(`  DEEPSEEK_API_KEY  ${config.deepseekApiKey ? "set" : "not set (optional)"}\n`);

const TEXTS = [
  "Cosine similarity measures the angle between vectors.",
  "The dot product of unit vectors equals cosine similarity.",
  "Pasta should be cooked al dente.",
];

const checkVectors = ([a, b, c]: number[][], dims: number) => {
  if (!a || !b || !c) throw new Error("expected 3 separate vectors");
  if (a.length !== dims) throw new Error(`expected ${dims} dims, got ${a.length}`);
  const related = dot(a, b);
  const unrelated = dot(a, c);
  if (related <= unrelated) throw new Error(`similar texts should score higher (${related.toFixed(3)} vs ${unrelated.toFixed(3)})`);
  return `3 vectors × ${a.length} dims, related=${related.toFixed(3)} > unrelated=${unrelated.toFixed(3)}`;
};

console.log("Checks");
if (browser) {
  // The web app runs this model in the browser; here the same ONNX model runs in Node.
  await step(`Local embedding model (${config.localEmbedModel})`, async () => {
    const model = await loadLocalEmbedder(config.localEmbedModel, { device: "cpu" });
    return checkVectors(await model.embed(TEXTS, "document"), model.spec.dims);
  });
} else {
  await step(`Gemini embeddings (${config.embedModel})`, async () =>
    checkVectors(await embedTexts(TEXTS, "document"), config.embedDims),
  );
}

await step(`Query rewrite (${config.chatModel})`, async () => {
  const res = await completeJson<{ standaloneQuestion?: string }>({
    system: 'Return JSON {"standaloneQuestion": string} with the spelling of the question fixed.',
    user: "what is tiem complexxity?",
  });
  if (!res.standaloneQuestion) throw new Error("model did not return the expected JSON");
  return `"${res.standaloneQuestion}"`;
});

await step(`Streaming answer (${config.chatModel})`, async () => {
  let text = "";
  let chunks = 0;
  for await (const delta of streamChat({ system: "Answer in one short sentence.", user: "What is 2 + 2?" })) {
    text += delta;
    chunks++;
  }
  if (!text.trim()) throw new Error("empty answer");
  return `${chunks} chunk(s): "${text.trim().slice(0, 60)}"`;
});

if (config.deepseekApiKey) {
  await step("DeepSeek models available to your key", async () => {
    const res = await fetch(`${config.deepseekBaseUrl}/models`, {
      headers: { Authorization: `Bearer ${config.deepseekApiKey}` },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { data?: { id: string }[] };
    const ids = (body.data ?? []).map((m) => m.id);
    const note = ids.includes(config.deepseekModel) ? "" : `  ⚠ DEEPSEEK_MODEL=${config.deepseekModel} is not in this list`;
    return `${ids.join(", ")}${note}`;
  });
}

console.log(failures ? `\n${failures} check(s) failed.\n` : "\nAll checks passed.\n");
process.exit(failures ? 1 : 0);
