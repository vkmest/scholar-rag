import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { devApi } from "./dev-api.ts";

const ISOLATION_HEADERS = {
  "Cross-Origin-Opener-Policy": "same-origin",
  // "credentialless" (unlike "require-corp") still allows loading the model from the
  // Hugging Face CDN. Browsers without support simply fall back to a single thread.
  "Cross-Origin-Embedder-Policy": "credentialless",
};

export default defineConfig(({ mode }) => {
  // Make server-only secrets from .env / .env.local available to the dev API
  // (process.env). They are NOT exposed to the browser: only VITE_* vars are.
  for (const [key, value] of Object.entries(loadEnv(mode, process.cwd(), ""))) {
    process.env[key] ??= value;
  }

  return {
    plugins: [react(), tailwindcss(), devApi()],
    // Cross-origin isolation lets the in-browser embedding model use multi-threaded
    // WebAssembly (SharedArrayBuffer): ~2.5x faster indexing. Production sets the same
    // headers in vercel.json. Not enabled for `vite dev`, where Vite's dev-only worker
    // URL (?worker_file) fails to start under isolation; dev simply runs single-threaded.
    preview: { headers: ISOLATION_HEADERS },
    worker: { format: "es" as const },
  };
});
