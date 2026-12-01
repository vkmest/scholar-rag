import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { devApi } from "./dev-api.ts";

export default defineConfig(({ mode }) => {
  // Make server-only secrets from .env / .env.local available to the dev API
  // (process.env). They are NOT exposed to the browser: only VITE_* vars are.
  for (const [key, value] of Object.entries(loadEnv(mode, process.cwd(), ""))) {
    process.env[key] ??= value;
  }

  return {
    plugins: [react(), tailwindcss(), devApi()],
  };
});
