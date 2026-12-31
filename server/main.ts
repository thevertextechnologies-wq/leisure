/**
 * The always-running server, for Railway. Without APP_URL it only does WhatsApp, for a portal that is on Vercel
 * (there WHATSAPP_URL is the address of this server). With APP_URL it is the whole portal: pages, API and WhatsApp.
 */
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import handleApi from "./node-adapter.js";
import { mayWake, WAKE_PATH, worker } from "./whatsapp/state.js";
import { startWorker } from "./whatsapp/worker.js";

const missing = ["DATABASE_URL", "AUTH_SECRET"].filter((name) => !process.env[name]);
if (missing.length) throw new Error(`Set these variables first: ${missing.join(", ")}`);
const wholePortal = !!process.env.APP_URL;
if (wholePortal && (!URL.canParse(process.env.APP_URL!) || !new URL(process.env.APP_URL!).hostname)) throw new Error("APP_URL must be the full address, such as https://portal.example.com. On Railway: first generate a domain under Settings, Networking.");

const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".png": "image/png", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8" };
type File = { type: string; body: Buffer; br?: Buffer; gzip?: Buffer };
/** All pages, read once. A request can only name one of these, so no other file can be reached. */
const files = new Map<string, File>();
for (const entry of wholePortal ? readdirSync("dist", { recursive: true, withFileTypes: true }) : []) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  const body = readFileSync(path);
  const small = body.length > 1024 && /\.(html|js|css|svg|json|txt)$/.test(entry.name);
  files.set(path.replaceAll("\\", "/").slice("dist".length), {
    type: types[extname(entry.name)] ?? "application/octet-stream", body,
    ...(small ? { br: brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }), gzip: gzipSync(body) } : {}),
  });
}
if (wholePortal && !files.has("/index.html")) throw new Error("dist/index.html is missing: run npm run build first");

// The same security headers as on Vercel, from the same place.
const headerRules = (JSON.parse(readFileSync("vercel.json", "utf8")).headers as { source: string; headers: { key: string; value: string }[] }[]).map((rule) => ({ test: new RegExp(`^${rule.source}$`), headers: rule.headers }));

function servePage(req: IncomingMessage, res: ServerResponse, path: string) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    return void res.end();
  }
  const isFile = files.has(path) && path !== "/index.html";
  // A file of an older version is gone; the page itself must not arrive in its place.
  if (!isFile && /^\/(assets|fonts)\//.test(path)) {
    res.statusCode = 404;
    res.setHeader("Cache-Control", "no-store");
    return void res.end();
  }
  const file = files.get(isFile ? path : "/index.html")!;
  if (!res.hasHeader("Cache-Control")) res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
  res.setHeader("Content-Type", file.type);
  const accepts = String(req.headers["accept-encoding"] ?? "");
  const encoding = file.br && /\bbr\b/.test(accepts) ? "br" : file.gzip && /\bgzip\b/.test(accepts) ? "gzip" : null;
  if (file.br) res.setHeader("Vary", "Accept-Encoding");
  if (encoding) res.setHeader("Content-Encoding", encoding);
  const body = encoding ? file[encoding]! : file.body;
  res.setHeader("Content-Length", body.length);
  res.end(req.method === "HEAD" ? undefined : body);
}

const server = createServer((req, res) => {
  const path = (req.url ?? "/").split("?")[0];
  if (path === "/healthz") return void res.end("ok");
  // The portal on Vercel says that there is something to do. It carries no data: the worker looks in the database.
  if (path === WAKE_PATH) {
    const allowed = mayWake(req.headers.authorization);
    if (allowed && req.method === "POST") worker.wake?.();
    res.statusCode = !allowed ? 401 : worker.wake ? 204 : 503;
    return void res.end();
  }
  if (!wholePortal) {
    res.statusCode = 404;
    return void res.end();
  }
  for (const rule of headerRules) if (rule.test.test(path)) for (const { key, value } of rule.headers) res.setHeader(key, value);
  if (!path.startsWith("/api/")) return servePage(req, res, path);
  handleApi(req, res).catch((error) => {
    console.error("request failed", error instanceof Error ? error.name : "error");
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  });
});
// A little longer than the proxy in front, so it never uses a connection that is just closing.
server.keepAliveTimeout = 75_000;

let stopWorker: (() => Promise<void>) | undefined;
const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  console.log(`${wholePortal ? "Portal and WhatsApp" : "WhatsApp only"} on port ${port}`);
  // The portal also works when WhatsApp cannot start. It tries again after a while.
  const begin = () => startWorker().then((stop) => { stopWorker = stop; }, (e) => { console.error("WhatsApp did not start", e instanceof Error ? e.name : "error"); setTimeout(begin, 60_000); });
  void begin();
});
process.on("unhandledRejection", (e) => console.error("unexpected", e instanceof Error ? e.name : "error"));
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  server.close();
  server.closeIdleConnections();
  await stopWorker?.().catch(() => {});
  process.exit(0);
}
process.on("SIGTERM", close);
process.on("SIGINT", close);
