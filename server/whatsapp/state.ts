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
  const value = process.env.WHATSAPP_URL?.trim();
  if (!value) return null;
  const url = /^https?:\/\//.test(value) ? value : `https://${value}`;
  return URL.canParse(url) ? new URL(WAKE_PATH, url) : null;
}
async function call(method: "GET" | "POST") {
  const url = address();
  if (!url) return false;
  const res = await fetch(url, { method, headers: { authorization: `Bearer ${pass()}` }, redirect: "error", signal: AbortSignal.timeout(6000) }).catch(() => null);
  return res?.status === 204;
}

let seenAt = 0;
/** Whether something is there that can link and send. An answer counts for a short while, as the page asks often. */
export async function workerRunning() {
  if (worker.wake) return true;
  if (Date.now() - seenAt < 20_000) return true;
  const there = await call("GET");
  if (there) seenAt = Date.now();
  return there;
}
/** Waited for, because Vercel stops a function as soon as it has answered. */
export async function wakeWorker() {
  if (worker.wake) worker.wake();
  else if (!(await call("POST"))) seenAt = 0;
}
