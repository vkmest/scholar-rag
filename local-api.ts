/**
 * Vite plugin that serves the API route handlers in /api from the same server
 * as the frontend, both for `npm run dev` and for `npm run preview` / `npm start`.
 *
 *   /api/answer  ->  api/answer.ts  ->  export const POST = (request: Request) => Response
 *
 * The handlers use the standard Web Request/Response API, so they could also run
 * unchanged on any serverless platform that supports it.
 */
import { existsSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import type { Connect, Plugin } from "vite";

type Handler = (request: Request) => Response | Promise<Response>;
type ModuleLoader = (file: string) => Promise<Record<string, Handler | undefined>>;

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

const apiMiddleware =
  (root: string, load: ModuleLoader, log: (msg: string) => void): Connect.NextHandleFunction =>
  async (req, res, next) => {
    const match = req.url?.match(/^\/api\/([a-z0-9-]+)\/?(\?.*)?$/i);
    if (!match) return next();

    const file = path.join(root, "api", `${match[1]}.ts`);
    if (!existsSync(file)) return next();

    try {
      const mod = await load(file);
      const handler = mod[req.method ?? "GET"];
      if (!handler) {
        res.statusCode = 405;
        return res.end(JSON.stringify({ error: `Method ${req.method} not allowed.` }));
      }
      await sendWebResponse(await handler(await toWebRequest(req)), res);
    } catch (err) {
      log(`[api] ${(err as Error).stack ?? err}`);
      res.statusCode = 500;
      res.end(JSON.stringify({ error: "The local API crashed, see the terminal." }));
    }
  };

export const localApi = (): Plugin => ({
  name: "local-api",
  // `npm run dev`: load handlers through Vite, so edits apply without a restart.
  configureServer(server) {
    server.middlewares.use(
      apiMiddleware(server.config.root, (file) => server.ssrLoadModule(file) as never, (m) => server.config.logger.error(m)),
    );
  },
  // `npm run preview` / `npm start`: load the TypeScript handlers with tsx.
  configurePreviewServer(server) {
    const load: ModuleLoader = async (file) => {
      const { tsImport } = await import("tsx/esm/api");
      return tsImport(pathToFileURL(file).href, import.meta.url);
    };
    server.middlewares.use(apiMiddleware(server.config.root, load, (m) => server.config.logger.error(m)));
  },
});
