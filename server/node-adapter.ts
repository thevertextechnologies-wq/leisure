/** Bridges Node's (req, res), used by Vercel and the Vite dev server, to router.ts. */
import type { IncomingMessage, ServerResponse } from "node:http";
import { gzipSync } from "node:zlib";
import { dispatch } from "./router.js";
import { MAX_FILE_BYTES } from "./storage.js";

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://internal");
  // vercel.json rewrites /api/v1/* to this function as ?__route=v1/...; restore the real path.
  const routed = url.searchParams.get("__route");
  if (routed !== null) url.pathname = `/api/${routed}`;

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_FILE_BYTES) {
      res.statusCode = 413;
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Connection", "close");
      res.end(JSON.stringify({ error: "Files can be at most 4 MB" }));
      return;
    }
    chunks.push(chunk);
  }

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
  }
  const response = await dispatch(
    new Request(url, { method: req.method, headers, body: chunks.length ? new Uint8Array(Buffer.concat(chunks)) : undefined }),
  );

  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  res.setHeader("Cache-Control", "no-store");
  const body = Buffer.from(await response.arrayBuffer());
  // Vercel does this by itself.
  if (!process.env.VERCEL && body.length > 1024 && response.headers.get("content-type")?.startsWith("application/json") && /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""))) {
    res.setHeader("Content-Encoding", "gzip");
    res.setHeader("Vary", "Accept-Encoding");
    return void res.end(gzipSync(body));
  }
  res.end(body);
}

// Vercel must not consume the body before we read it.
export const config = { api: { bodyParser: false } };
