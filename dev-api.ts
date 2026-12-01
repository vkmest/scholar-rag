/**
 * Vite plugin that serves the files in /api exactly like Vercel does, so
 * `npm run dev` gives you the full app (frontend + API) without the Vercel CLI.
 *
 *   /api/answer  ->  api/answer.ts  ->  export const POST = (request: Request) => Response
 */
import { existsSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import type { Plugin, ViteDevServer } from "vite";

type Handler = (request: Request) => Response | Promise<Response>;

const toWebRequest = async (req: IncomingMessage): Promise<Request> => {
  const url = `http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) value.forEach((v) => headers.append(key, v));
    else if (value !== undefined) headers.set(key, value);
  }
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const chunks: Buffer[] = [];
  if (hasBody) for await (const chunk of req) chunks.push(chunk as Buffer);
  return new Request(url, { method: req.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined });
};

const sendWebResponse = async (response: Response, res: ServerResponse) => {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  if (!response.body) return res.end();
  Readable.fromWeb(response.body as import("node:stream/web").ReadableStream).pipe(res);
};

export const devApi = (): Plugin => ({
  name: "dev-api",
  apply: "serve",
  configureServer(server: ViteDevServer) {
    server.middlewares.use(async (req, res, next) => {
      const match = req.url?.match(/^\/api\/([a-z0-9-]+)\/?(\?.*)?$/i);
      if (!match) return next();

      const file = path.join(server.config.root, "api", `${match[1]}.ts`);
      if (!existsSync(file)) return next();

      try {
        const mod = (await server.ssrLoadModule(file)) as Record<string, Handler | undefined>;
        const handler = mod[req.method ?? "GET"];
        if (!handler) {
          res.statusCode = 405;
          return res.end(JSON.stringify({ error: `Method ${req.method} not allowed.` }));
        }
        await sendWebResponse(await handler(await toWebRequest(req)), res);
      } catch (err) {
        server.config.logger.error(`[dev-api] ${(err as Error).stack ?? err}`);
        res.statusCode = 500;
        res.end(JSON.stringify({ error: "Dev API crashed, see terminal." }));
      }
    });
  },
});
