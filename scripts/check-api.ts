/**
 * Smoke-tests your API keys and model names before you run the app.
 *
 *   npm run check:api
 */
import { config } from "../server/config";
import { embedTexts } from "../server/gemini";
import { completeJson, streamChat } from "../server/llm";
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

console.log("\nConfiguration");
console.log(`  GEMINI_API_KEY    ${config.geminiApiKey ? "set" : "MISSING (required)"}`);
console.log(`  DEEPSEEK_API_KEY  ${config.deepseekApiKey ? "set" : "not set (optional)"}`);
console.log(`  Embeddings        ${config.embedModel} (${config.embedDims} dims)`);
console.log(`  Answers           ${config.chatProvider} / ${config.chatModel}\n`);

console.log("Checks");
await step("Embeddings", async () => {
  const [a, b, c] = await embedTexts(
    ["Cosine similarity measures the angle between vectors.", "The dot product of unit vectors equals cosine similarity.", "Pasta should be cooked al dente."],
    "document",
  );
  if (!a || !b || !c) throw new Error("expected 3 separate vectors (got a merged batch)");
  if (a.length !== config.embedDims) throw new Error(`expected ${config.embedDims} dims, got ${a.length}`);
  const related = dot(a, b);
  const unrelated = dot(a, c);
  if (related <= unrelated) throw new Error(`similar texts should score higher (${related.toFixed(3)} vs ${unrelated.toFixed(3)})`);
  return `3 vectors × ${a.length} dims, related=${related.toFixed(3)} > unrelated=${unrelated.toFixed(3)}`;
});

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
