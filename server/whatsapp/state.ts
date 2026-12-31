/**
 * Connects the API with the WhatsApp worker, without asking the database all the time. In one process it is a call.
 * When the portal is on Vercel, WHATSAPP_URL is the address of the worker (server/main.ts on Railway), and the call goes there.
 */
import { hkdfSync, timingSafeEqual } from "node:crypto";

export const worker: { wake: (() => void) | null } = { wake: null };
export const WAKE_PATH = "/whatsapp/wake";

/** Both sides have the same AUTH_SECRET, so neither has to be given another key. */
const pass = () => Buffer.from(hkdfSync("sha256", process.env.AUTH_SECRET ?? "", "leisure-crm", "whatsapp-wake", 32)).toString("hex");
export function mayWake(authorization: string | undefined) {
  const [given, wanted] = [Buffer.from(authorization ?? ""), Buffer.from(`Bearer ${pass()}`)];
  return (process.env.AUTH_SECRET?.length ?? 0) >= 32 && given.length === wanted.length && timingSafeEqual(given, wanted);
}

function address() {
  // Pasted by hand: often with quotes, or without https. Railway answers http only with a redirect.
  const value = process.env.WHATSAPP_URL?.replace(/["'\s]/g, "");
  if (!value) return null;
  const local = /^http:\/\/(localhost|[^/]+\.railway\.internal)(:|\/|$)/.test(value);
  const url = local ? value : `https://${value.replace(/^https?:\/\//, "")}`;
  return URL.canParse(url) ? new URL(WAKE_PATH, url) : null;
}
async function call(method: "GET" | "POST") {
  const url = address();
  if (!url) return 0;
  const res = await fetch(url, { method, headers: { authorization: `Bearer ${pass()}` }, redirect: "error", signal: AbortSignal.timeout(6000) }).catch(() => null);
  return res?.status ?? 0;
}

let seenAt = 0;
/** Why nothing can be linked or sent now, or null when all is well. A good answer counts for a short while, as the page asks often. */
export async function workerProblem() {
  if (worker.wake || Date.now() - seenAt < 20_000) return null;
  if (!address()) return "The WhatsApp server is not connected yet. Set WHATSAPP_URL on Vercel to its Railway address, then redeploy on Vercel.";
  const status = await call("GET");
  if (status === 401) return "The WhatsApp server refuses the portal. AUTH_SECRET must be the same on Railway and on Vercel.";
  if (status !== 204) return "The WhatsApp server does not answer. Check on Railway that it runs, and that WHATSAPP_URL on Vercel is exactly its address.";
  seenAt = Date.now();
  return null;
}
/** Waited for, because Vercel stops a function as soon as it has answered. */
export async function wakeWorker() {
  if (worker.wake) worker.wake();
  else if ((await call("POST")) !== 204) seenAt = 0;
}
